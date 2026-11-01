export const dynamic = 'force-dynamic';

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { normalizeDomain } from "@/lib/domain";
import { provisionFreshSiteInSharedStack, removeSiteFromSharedStack, getHostingStackInfo } from "@/lib/shared-hosting";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

export async function GET() {
  try {
    await requireAuth();
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const sites = await db.select().from(wpSite).orderBy(wpSite.createdAt);
  return NextResponse.json(sites);
}

/**
 * POST /api/sites — Yeni site oluşturma (Paylaşımlı Hosting Container'da).
 * Domain her zaman normalize edilir: "https://site.com/" → "site.com"
 * (sondaki "/" veya protokol yüzünden yanlış kurulum yapılamaz).
 */
export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await request.json();
  const { name, wpAdminUser, wpAdminEmail, wpAdminPassword } = body as {
    name: string;
    domain: string;
    wpAdminUser?: string;
    wpAdminEmail?: string;
    wpAdminPassword?: string;
  };

  if (!name || !body.domain || !wpAdminEmail || !wpAdminPassword) {
    return NextResponse.json({ error: "name, domain, wpAdminEmail ve wpAdminPassword gerekli" }, { status: 400 });
  }

  let domain: string;
  try {
    domain = normalizeDomain(body.domain);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Geçersiz domain" }, { status: 400 });
  }

  const [existing] = await db.select().from(wpSite).where(eq(wpSite.domain, domain));
  if (existing) {
    return NextResponse.json({ error: `"${domain}" zaten kayıtlı bir sitede kullanılıyor` }, { status: 400 });
  }

  const stack = await getHostingStackInfo();
  if (!stack) {
    return NextResponse.json(
      { error: "Paylaşımlı Hosting Container bağlı değil. Önce Ayarlar > Paylaşımlı Hosting sayfasından bağlayın." },
      { status: 400 }
    );
  }

  let result: { dbName: string };
  try {
    result = await provisionFreshSiteInSharedStack({
      domain,
      wpAdminUser: wpAdminUser || "admin",
      wpAdminEmail,
      wpAdminPassword,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Site oluşturma hatası (${domain}):`, err);
    await logActivity({
      ctx, action: "site.create", targetType: "site", targetLabel: domain,
      status: "failed", details: msg.slice(0, 500),
    });
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  const now = new Date();
  const id = crypto.randomUUID();
  const [site] = await db
    .insert(wpSite)
    .values({
      id,
      name,
      domain,
      coolifyServiceId: stack.serviceUuid,
      coolifyProjectId: null,
      status: "active",
      phpVersion: "8.3",
      dbName: result.dbName,
      hostingMode: "shared",
      notes: null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await logActivity({
    ctx, action: "site.create", targetType: "site",
    targetId: site.id, targetLabel: domain, status: "success",
  });

  return NextResponse.json(site, { status: 201 });
}

export async function DELETE(request: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID gerekli" }, { status: 400 });

  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });
  if (site.hostingMode === "shared") {
    await removeSiteFromSharedStack(site.domain).catch((e) => console.error("Paylaşımlı container temizleme hatası:", e));
  }

  await db.delete(wpSite).where(eq(wpSite.id, id));
  await logActivity({
    ctx, action: "site.delete", targetType: "site",
    targetId: id, targetLabel: site.domain, status: "success",
  });
  return NextResponse.json({ success: true });
}
