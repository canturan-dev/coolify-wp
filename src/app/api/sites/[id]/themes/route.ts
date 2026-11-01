export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { runWpCliJsonForSite, runWpCliForSite, forceDeleteWpAssetForSite } from "@/lib/site-wp-cli";
import { cacheGet, cacheSet, cacheInvalidateSite, TTL } from "@/lib/cache";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

interface WpTheme {
  name: string;
  status: string;
  update: string;
  version: string;
  update_version?: string;
  title?: string;
}

/** WP-CLI'ye konumsal argüman olarak giden slug; "-" ile başlayan değerler
 *  `--exec=<php>` / `--require=<dosya>` gibi global WP-CLI seçeneği olarak
 *  yorumlanıp container'da keyfi PHP çalıştırılabiliyordu. */
const WP_SLUG_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

async function getSite(id: string) {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  return site ?? null;
}

/** GET — tema listesi */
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

  const cacheKey = `${id}:themes`;
  const cached = cacheGet<WpTheme[]>(cacheKey);
  if (cached) return NextResponse.json(cached);

  const themes = await runWpCliJsonForSite<WpTheme[]>(site, [
    "theme",
    "list",
    "--fields=name,status,update,version,update_version,title",
  ]);

  const data = themes ?? [];
  cacheSet(cacheKey, data, TTL.THEMES);
  return NextResponse.json(data);
}

/** PATCH — tema aktif et / güncelle */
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
    action: "activate" | "update";
  };
  if (typeof slug !== "string" || !WP_SLUG_RE.test(slug))
    return NextResponse.json({ error: "Geçersiz tema slug" }, { status: 400 });
  if (action !== "activate" && action !== "update")
    return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });

  const cmd = action === "activate"
    ? ["theme", "activate", slug]
    : ["theme", "update", slug];

  const result = await runWpCliForSite(site, cmd);
  if (result.code !== 0)
    return NextResponse.json({ error: result.stderr || result.stdout }, { status: 500 });

  await logActivity({ ctx, action: `site.theme.${action}`, targetType: "site", targetId: id, targetLabel: `${site.domain} · ${slug}` });
  cacheInvalidateSite(id);
  return NextResponse.json({ ok: true });
}

/** DELETE — tema sil */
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
  if (!slug) return NextResponse.json({ error: "Tema slug gerekli" }, { status: 400 });

  // WP_Filesystem sorunu nedeniyle wp theme delete yerine docker exec rm -rf kullan
  const result = await forceDeleteWpAssetForSite(site, "theme", slug);
  if (result.code !== 0)
    return NextResponse.json({ error: result.stderr || result.stdout }, { status: 500 });

  await logActivity({ ctx, action: "site.theme.delete", targetType: "site", targetId: id, targetLabel: `${site.domain} · ${slug}` });
  cacheInvalidateSite(id);
  return NextResponse.json({ ok: true });
}
