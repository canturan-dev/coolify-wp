export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { runWpCliForSite } from "@/lib/site-wp-cli";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

/** POST /api/cache/clear-all — tüm sitelerin önbelleğini temizler */
export async function POST(_req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const sites = await db.select().from(wpSite);
  const results: { domain: string; ok: boolean; error?: string }[] = [];

  // Paralel temizleme (tüm siteler için aynı anda)
  await Promise.allSettled(
    sites
      .filter((s) => !!s.coolifyServiceId)
      .map(async (s) => {
        try {
          const [objFlush, pageFlush] = await Promise.all([
            runWpCliForSite(s, ["cache", "flush"]),
            // WP Super Cache'in WP-CLI komutu yok; eval ile temizliyoruz
            runWpCliForSite(s, [
              "eval",
              "if(function_exists('wp_cache_clear_cache')){wp_cache_clear_cache();echo 'cleared';}else{echo 'skipped';}",
            ]),
          ]);
          const ok = objFlush.code === 0 || pageFlush.code === 0;
          results.push({ domain: s.domain, ok });
        } catch (err) {
          results.push({
            domain: s.domain,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })
  );

  const successCount = results.filter((r) => r.ok).length;
  await logActivity({ ctx, action: "site.cache.clear-all", targetType: "system", targetLabel: `${successCount}/${results.length} site` });
  return NextResponse.json({ ok: true, successCount, total: results.length, results });
}
