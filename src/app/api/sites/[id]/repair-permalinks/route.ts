export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";
import { ensureHostingStack, olsDocRoot, resolveOlsContainer } from "@/lib/shared-hosting";
import { connectCoolifyServerSSH } from "@/lib/ssh";
import { runWpCliOnContainer } from "@/lib/wp-cli";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/sites/[id]/repair-permalinks
 * OLS'de pretty permalink'lerin 404 vermesini düzeltir:
 *  1. WordPress permalink yapısını /%postname%/ olarak ayarlar
 *  2. wp rewrite flush --hard → .htaccess yeniden yazılır
 *  3. lswsctrl restart → OLS yeni .htaccess'i yükler
 */
export async function POST(_req: Request, { params }: Ctx) {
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

  try {
    const stack = await ensureHostingStack();
    const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
    try {
      const olsContainer = await resolveOlsContainer(ssh, stack);
      const docRoot = olsDocRoot(site.domain);

      // 1) Permalink yapısını /%postname%/ olarak ayarla
      await runWpCliOnContainer(ssh, olsContainer, docRoot, [
        "option", "update", "permalink_structure", "/%postname%/",
      ]);

      // 2) .htaccess rewrite kurallarını yeniden yaz
      await runWpCliOnContainer(ssh, olsContainer, docRoot, ["rewrite", "flush", "--hard"]);

      // 3) OLS'yi yeniden başlat — yeni .htaccess'i tanısın
      await ssh.execCommand(`docker exec -u 0 ${olsContainer} /usr/local/lsws/bin/lswsctrl restart`);

      await logActivity({
        ctx,
        action: "site.repair.permalinks",
        targetType: "site",
        targetId: id,
        targetLabel: site.domain,
        status: "success",
      });

      return NextResponse.json({ ok: true, message: "Permalink kuralları yenilendi, OLS yeniden başlatıldı" });
    } finally {
      ssh.dispose();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
