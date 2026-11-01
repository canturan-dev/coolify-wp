export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { runWpCliForSite, forceDeleteWpAssetForSite } from "@/lib/site-wp-cli";
import { fixPermissions } from "@/lib/file-manager";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

async function getSite(id: string) {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  return site ?? null;
}

/** GET — bakım modu ve arama motoru durumu */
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

  const [maintResult, indexResult] = await Promise.allSettled([
    runWpCliForSite(site, ["maintenance-mode", "status"]),
    runWpCliForSite(site, ["option", "get", "blog_public"]),
  ]);

  // "not active" de "active" içerdiğinden ayrıca kontrol ediliyor
  const maintenanceActive =
    maintResult.status === "fulfilled" &&
    !maintResult.value.stdout.toLowerCase().includes("not active") &&
    maintResult.value.stdout.toLowerCase().includes("active");

  const searchIndexEnabled =
    indexResult.status === "fulfilled" &&
    indexResult.value.stdout.trim() === "1";

  return NextResponse.json({ maintenanceActive, searchIndexEnabled });
}

/** POST — bakım modu, arama motoru, cache, şifre, izin ve memory işlemleri */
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

  const body = (await req.json()) as {
    action:
      | "maintenance-on"
      | "maintenance-off"
      | "search-index-on"
      | "search-index-off"
      | "flush-cache"
      | "reset-password"
      | "fix-permissions"
      | "fix-memory"
      | "delete-theme"
      | "delete-plugin";
    username?: string;
    password?: string;
    theme?: string;
    plugin?: string;
  };

  let result;

  switch (body.action) {
    case "maintenance-on":
      result = await runWpCliForSite(site, ["maintenance-mode", "activate"]);
      break;
    case "maintenance-off":
      result = await runWpCliForSite(site, ["maintenance-mode", "deactivate"]);
      break;
    case "search-index-on":
      result = await runWpCliForSite(site, ["option", "update", "blog_public", "1"]);
      break;
    case "search-index-off":
      result = await runWpCliForSite(site, ["option", "update", "blog_public", "0"]);
      break;
    case "flush-cache":
      result = await runWpCliForSite(site, ["cache", "flush"]);
      break;
    case "reset-password": {
      const username = body.username?.trim();
      const password = body.password?.trim();
      if (!username || !password)
        return NextResponse.json({ error: "Kullanıcı adı ve yeni şifre gerekli" }, { status: 400 });
      // "-" ile başlayan kullanıcı adı WP-CLI global seçeneği (--exec=<php> vb.) olarak yorumlanır
      if (username.startsWith("-"))
        return NextResponse.json({ error: "Geçersiz kullanıcı adı" }, { status: 400 });
      result = await runWpCliForSite(site, ["user", "update", username, `--user_pass=${password}`]);
      break;
    }
    case "fix-permissions": {
      // Paylaşımlı container'da docroot sahipliği + izinleri düzelt (www-data, 755/644)
      try {
        await fixPermissions(site.domain);
        await logActivity({ ctx, action: "site.maintenance.fix-permissions", targetType: "site", targetId: id, targetLabel: site.domain });
        return NextResponse.json({ ok: true, output: "Dosya sahipliği ve izinler düzeltildi (www-data, 755/644)" });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return NextResponse.json({ error: msg }, { status: 500 });
      }
    }
    case "fix-memory": {
      // wp-config.php'ye WP bellek limitlerini yazar (OLS/lsphp uyumlu yöntem)
      const memRes = await runWpCliForSite(site, ["config", "set", "WP_MEMORY_LIMIT", "512M"]);
      if (memRes.code !== 0 && memRes.code !== null)
        return NextResponse.json({ error: memRes.stderr || memRes.stdout }, { status: 500 });
      await runWpCliForSite(site, ["config", "set", "WP_MAX_MEMORY_LIMIT", "512M"]).catch(() => {});
      await logActivity({ ctx, action: "site.maintenance.fix-memory", targetType: "site", targetId: id, targetLabel: site.domain });
      return NextResponse.json({ ok: true, output: "WP_MEMORY_LIMIT=512M olarak ayarlandı (wp-config.php)" });
    }
    case "delete-theme": {
      const theme = body.theme?.trim();
      if (!theme) return NextResponse.json({ error: "Tema adı gerekli" }, { status: 400 });
      const delTheme = await forceDeleteWpAssetForSite(site, "theme", theme);
      if (delTheme.code !== 0)
        return NextResponse.json({ error: delTheme.stderr || delTheme.stdout }, { status: 500 });
      await logActivity({ ctx, action: "site.theme.delete", targetType: "site", targetId: id, targetLabel: `${site.domain} · ${theme}` });
      return NextResponse.json({ ok: true });
    }
    case "delete-plugin": {
      const plugin = body.plugin?.trim();
      if (!plugin) return NextResponse.json({ error: "Plugin adı gerekli" }, { status: 400 });
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(plugin))
        return NextResponse.json({ error: "Geçersiz plugin adı" }, { status: 400 });
      await runWpCliForSite(site, ["plugin", "deactivate", plugin]);
      const delPlugin = await forceDeleteWpAssetForSite(site, "plugin", plugin);
      if (delPlugin.code !== 0)
        return NextResponse.json({ error: delPlugin.stderr || delPlugin.stdout }, { status: 500 });
      await logActivity({ ctx, action: "site.plugin.delete", targetType: "site", targetId: id, targetLabel: `${site.domain} · ${plugin}` });
      return NextResponse.json({ ok: true });
    }
    default:
      return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });
  }

  if (result.code !== 0)
    return NextResponse.json({ error: result.stderr || result.stdout }, { status: 500 });

  await logActivity({ ctx, action: `site.maintenance.${body.action}`, targetType: "site", targetId: id, targetLabel: site.domain });
  return NextResponse.json({ ok: true });
}
