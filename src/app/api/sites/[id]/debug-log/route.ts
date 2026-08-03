export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { runWpCliForSite } from "@/lib/site-wp-cli";
import { tailFile, clearFile } from "@/lib/file-manager";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

const DEBUG_LOG_REL = "wp-content/debug.log";
const TAIL_BYTES = 200_000; // ~son 200KB — canlı görüntüleyici için yeterli, panel donmasın

async function getSite(id: string) {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  return site ?? null;
}

/** WP_DEBUG/WP_DEBUG_LOG'un tanımlı olup olmadığını `defined()` ile güvenli kontrol eder (tanımsızsa hata FIRLATMAZ). */
async function checkDebugConstant(site: { domain: string }, constant: "WP_DEBUG" | "WP_DEBUG_LOG") {
  const res = await runWpCliForSite(site, ["eval", `echo (defined('${constant}') && constant('${constant}')) ? '1' : '0';`]);
  return res.code === 0 && res.stdout.trim() === "1";
}

/** GET — debug durumu + son log içeriği */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const site = await getSite(id);
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  const [debugEnabled, debugLogEnabled, log] = await Promise.all([
    checkDebugConstant(site, "WP_DEBUG"),
    checkDebugConstant(site, "WP_DEBUG_LOG"),
    tailFile(site.domain, DEBUG_LOG_REL, TAIL_BYTES),
  ]);

  return NextResponse.json({
    debugEnabled,
    debugLogEnabled,
    exists: log.exists,
    sizeBytes: log.size,
    truncated: log.exists && log.size > TAIL_BYTES,
    content: log.content,
  });
}

/** POST — debug modunu aç/kapat veya log dosyasını temizle */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const site = await getSite(id);
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  const { action } = (await req.json()) as { action: "enable" | "disable" | "clear" };

  if (action === "clear") {
    await clearFile(site.domain, DEBUG_LOG_REL);
    await logActivity({ ctx, action: "site.debug-log.clear", targetType: "site", targetId: id, targetLabel: site.domain });
    return NextResponse.json({ ok: true });
  }

  if (action === "enable" || action === "disable") {
    const on = action === "enable";
    // WP_DEBUG_LOG sadece WP_DEBUG açıkken çalışır; kapatırken ikisini de kapatıyoruz.
    // WP_DEBUG_DISPLAY=false ile hatalar ekrana DEĞİL sadece log dosyasına yazılır
    // (canlı sitede hataları ziyaretçiye göstermemek için).
    const results = await Promise.all([
      runWpCliForSite(site, ["config", "set", "WP_DEBUG", on ? "true" : "false", "--raw", "--add"]),
      runWpCliForSite(site, ["config", "set", "WP_DEBUG_LOG", on ? "true" : "false", "--raw", "--add"]),
      runWpCliForSite(site, ["config", "set", "WP_DEBUG_DISPLAY", "false", "--raw", "--add"]),
    ]);
    const failed = results.find((r) => r.code !== 0);
    if (failed) return NextResponse.json({ error: failed.stderr || failed.stdout }, { status: 500 });

    await logActivity({ ctx, action: `site.debug-log.${action}`, targetType: "site", targetId: id, targetLabel: site.domain });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });
}
