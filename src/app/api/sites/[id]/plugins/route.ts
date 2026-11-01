export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { runWpCliJsonForSite, runWpCliForSite, forceDeleteWpAssetForSite } from "@/lib/site-wp-cli";
import { cacheGet, cacheSet, cacheInvalidateSite, TTL } from "@/lib/cache";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

interface WpPlugin {
  name: string;
  status: string;
  update: string;
  version: string;
  update_version?: string;
  title?: string;
  description?: string;
}

/** WP-CLI'ye konumsal argüman olarak giden slug; "-" ile başlayan değerler
 *  `--exec=<php>` / `--require=<dosya>` gibi global WP-CLI seçeneği olarak
 *  yorumlanıp container'da keyfi PHP çalıştırılabiliyordu. */
const WP_SLUG_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

async function getSite(id: string) {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  return site ?? null;
}

/** GET — eklenti listesi */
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

  const cacheKey = `${id}:plugins`;
  const cached = cacheGet<WpPlugin[]>(cacheKey);
  if (cached) return NextResponse.json(cached);

  const plugins = await runWpCliJsonForSite<WpPlugin[]>(site, [
    "plugin",
    "list",
    "--fields=name,status,update,version,update_version,title",
  ]);

  const data = plugins ?? [];
  cacheSet(cacheKey, data, TTL.PLUGINS);
  return NextResponse.json(data);
}

/** POST — eklenti yükle */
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

  const { slug } = (await req.json()) as { slug: string };
  if (!slug) return NextResponse.json({ error: "Eklenti slug gerekli" }, { status: 400 });
  // Slug validation: sadece WordPress plugin slug formatı (küçük harf, rakam, tire)
  const safeSlug = slug.trim().replace(/[^a-z0-9\-_]/gi, "");
  if (!safeSlug || !WP_SLUG_RE.test(safeSlug)) return NextResponse.json({ error: "Geçersiz eklenti slug" }, { status: 400 });

  const result = await runWpCliForSite(site, ["plugin", "install", safeSlug, "--activate"]);
  if (result.code !== 0)
    return NextResponse.json({ error: result.stderr || result.stdout }, { status: 500 });

  await logActivity({ ctx, action: "site.plugin.install", targetType: "site", targetId: id, targetLabel: `${site.domain} · ${safeSlug}` });
  cacheInvalidateSite(id);
  return NextResponse.json({ ok: true });
}

/** PATCH — eklenti aktif/deaktif/güncelle */
export async function PATCH(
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

  const { slug, action } = (await req.json()) as {
    slug: string;
    action: "activate" | "deactivate" | "update";
  };
  if (typeof slug !== "string" || !WP_SLUG_RE.test(slug))
    return NextResponse.json({ error: "Geçersiz eklenti slug" }, { status: 400 });

  const cmdMap = {
    activate: ["plugin", "activate", slug],
    deactivate: ["plugin", "deactivate", slug],
    update: ["plugin", "update", slug],
  };

  const cmd = Object.hasOwn(cmdMap, action) ? cmdMap[action] : undefined;
  if (!cmd) return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });

  const result = await runWpCliForSite(site, cmd);
  if (result.code !== 0)
    return NextResponse.json({ error: result.stderr || result.stdout }, { status: 500 });

  await logActivity({ ctx, action: `site.plugin.${action}`, targetType: "site", targetId: id, targetLabel: `${site.domain} · ${slug}` });
  cacheInvalidateSite(id);
  return NextResponse.json({ ok: true });
}

/** DELETE — eklenti sil */
export async function DELETE(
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

  const { slug } = (await req.json()) as { slug: string };
  if (!slug) return NextResponse.json({ error: "Eklenti slug gerekli" }, { status: 400 });
  if (typeof slug !== "string" || !WP_SLUG_RE.test(slug))
    return NextResponse.json({ error: "Geçersiz eklenti slug" }, { status: 400 });

  await runWpCliForSite(site, ["plugin", "deactivate", slug]);

  const delResult = await forceDeleteWpAssetForSite(site, "plugin", slug);
  if (delResult.code !== 0)
    return NextResponse.json({ error: delResult.stderr || delResult.stdout }, { status: 500 });

  await logActivity({ ctx, action: "site.plugin.delete", targetType: "site", targetId: id, targetLabel: `${site.domain} · ${slug}` });
  cacheInvalidateSite(id);
  return NextResponse.json({ ok: true });
}
