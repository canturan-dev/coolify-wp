export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { normalizeDomain } from "@/lib/domain";
import { changeSiteDomainInSharedStack } from "@/lib/shared-hosting";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });
  return NextResponse.json(site);
}

/**
 * PATCH /api/sites/[id] — site güncelleme.
 *  - { name }   → sadece görünen adı değiştirir
 *  - { domain } → TAM domain taşıma: OLS vhost + dosya dizini + Traefik routing
 *                 + veritabanındaki tüm URL'ler (wp search-replace) güncellenir.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as { name?: string; domain?: string };
  const updates: Partial<typeof wpSite.$inferInsert> = {};

  if (body.name && body.name.trim() && body.name.trim() !== site.name) {
    updates.name = body.name.trim();
  }

  if (body.domain) {
    let newDomain: string;
    try {
      newDomain = normalizeDomain(body.domain);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Geçersiz domain" }, { status: 400 });
    }

    if (newDomain !== site.domain) {
      if (site.hostingMode !== "shared") {
        return NextResponse.json(
          { error: "Domain değiştirme sadece Paylaşımlı Hosting'deki siteler için destekleniyor" },
          { status: 400 }
        );
      }
      const [dup] = await db.select().from(wpSite).where(eq(wpSite.domain, newDomain));
      if (dup) return NextResponse.json({ error: `"${newDomain}" başka bir sitede kayıtlı` }, { status: 400 });

      try {
        await changeSiteDomainInSharedStack(site.domain, newDomain);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Domain değiştirme hatası (${site.domain} → ${newDomain}):`, err);
        return NextResponse.json({ error: msg }, { status: 500 });
      }
      updates.domain = newDomain;
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(site);
  }

  updates.updatedAt = new Date();
  const [updated] = await db.update(wpSite).set(updates).where(eq(wpSite.id, id)).returning();
  await logActivity({ ctx, action: "site.update", targetType: "site", targetId: id, targetLabel: updated.domain });
  return NextResponse.json(updated);
}
