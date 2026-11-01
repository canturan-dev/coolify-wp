export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { runWpCliJsonForSite, runWpCliForSite, extractJson } from "@/lib/site-wp-cli";
import { cacheGet, cacheSet, cacheInvalidateSite, TTL } from "@/lib/cache";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

interface CoreUpdate {
  version: string;
  update_type: string;
}

/** WP-CLI'ye konumsal argüman olarak giden slug; "-" ile başlayan değerler
 *  `--exec=<php>` / `--require=<dosya>` gibi global WP-CLI seçeneği olarak
 *  yorumlanıp container'da keyfi PHP çalıştırılabiliyordu. */
const WP_SLUG_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

async function getSite(id: string) {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  return site ?? null;
}

/** GET — mevcut güncellemeleri listele */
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
  if (!site.coolifyServiceId)
    return NextResponse.json({ error: "Coolify servis ID yok" }, { status: 400 });

  const cacheKey = `${id}:updates`;
  const cached = cacheGet<object>(cacheKey);
  if (cached) return NextResponse.json(cached);

  const [coreCheckResult, pluginUpdates, themeUpdates] = await Promise.allSettled([
    // --format=json: güncelleme varsa JSON dizi döner, yoksa exit 1 + boş çıktı
    runWpCliForSite(site, ["core", "check-update", "--format=json"]),
    runWpCliJsonForSite<{ name: string; version: string; update_version: string; title?: string }[]>(
      site,
      ["plugin", "list", "--update=available", "--fields=name,version,update_version,title"]
    ),
    runWpCliJsonForSite<{ name: string; version: string; update_version: string; title?: string }[]>(
      site,
      ["theme", "list", "--update=available", "--fields=name,version,update_version,title"]
    ),
  ]);

  // wp core check-update --format=json:
  //   güncelleme varsa → exit 0 + [{"version":"x","update_type":"major",...}]
  //   güncel ise       → exit 1 + "" veya "Success: ..." (JSON değil)
  let coreUpdates: CoreUpdate[] = [];
  if (coreCheckResult.status === "fulfilled") {
    const { code, stdout } = coreCheckResult.value;
    const out = stdout.trim();
    if (code === 0 && out.startsWith("[")) {
      try {
        const parsed = JSON.parse(extractJson(out)) as Array<{ version: string; update_type?: string }>;
        coreUpdates = parsed.map((u) => ({
          version: u.version,
          update_type: u.update_type ?? "unknown",
        }));
      } catch {
        // JSON parse hatası — güncelleme yok kabul et
      }
    }
  }

  const data = {
    core: coreUpdates,
    plugins: pluginUpdates.status === "fulfilled" ? (pluginUpdates.value ?? []) : [],
    themes: themeUpdates.status === "fulfilled" ? (themeUpdates.value ?? []) : [],
  };
  cacheSet(cacheKey, data, TTL.UPDATES);
  return NextResponse.json(data);
}

/** POST — güncelleme uygula */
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
  if (!site.coolifyServiceId)
    return NextResponse.json({ error: "Coolify servis ID yok" }, { status: 400 });

  const { type, slug } = (await req.json()) as {
    type: "core" | "plugin" | "theme" | "all-plugins" | "all-themes";
    slug?: string;
  };
  if (slug !== undefined && (typeof slug !== "string" || !WP_SLUG_RE.test(slug)))
    return NextResponse.json({ error: "Geçersiz slug" }, { status: 400 });

  let result;
  if (type === "core") {
    result = await runWpCliForSite(site, ["core", "update"]);
  } else if (type === "plugin" && slug) {
    result = await runWpCliForSite(site, ["plugin", "update", slug]);
  } else if (type === "theme" && slug) {
    result = await runWpCliForSite(site, ["theme", "update", slug]);
  } else if (type === "all-plugins") {
    result = await runWpCliForSite(site, ["plugin", "update", "--all"]);
  } else if (type === "all-themes") {
    result = await runWpCliForSite(site, ["theme", "update", "--all"]);
  } else {
    return NextResponse.json({ error: "Geçersiz güncelleme türü" }, { status: 400 });
  }

  if (result.code !== 0)
    return NextResponse.json({ error: result.stderr || result.stdout }, { status: 500 });

  await logActivity({ ctx, action: `site.update.${type}`, targetType: "site", targetId: id, targetLabel: `${site.domain}${slug ? ` · ${slug}` : ""}` });
  cacheInvalidateSite(id);
  return NextResponse.json({ ok: true, output: result.stdout });
}
