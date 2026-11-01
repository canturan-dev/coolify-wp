export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { runWpCliForSite, resolveSiteContainer } from "@/lib/site-wp-cli";
import { connectCoolifyServerSSH } from "@/lib/ssh";
import { getHostingStackInfo } from "@/lib/shared-hosting";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";
import { getConfig } from "@/lib/config";

type Ctx = { params: Promise<{ id: string }> };

// Redis bilgileri Ayarlar sayfasından DB'ye (app_settings) kaydedilebiliyor —
// önceden SADECE env okunuyordu, DB'den yapılandırılmış kurulumlarda "enable"
// her zaman "SHARED_REDIS_HOST tanımlı değil" hatası veriyordu (repair-db'deki
// Faz 27 hatasının aynısı). getConfig() DB → env fallback yapar.
async function getRedisConfig() {
  const cfg = await getConfig();
  return {
    REDIS_HOST: cfg.redisHost || "",
    REDIS_PORT: cfg.redisPort || "6379",
    REDIS_PASS: cfg.redisPassword || "",
  };
}

async function getSite(id: string) {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  return site ?? null;
}

/** GET /api/sites/[id]/cache — önbellek durumunu döndürür */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const site = await getSite(id);
  if (!site?.coolifyServiceId) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  const [lscache, redisPlugin, redisStatus] = await Promise.all([
    runWpCliForSite(site, ["plugin", "is-active", "litespeed-cache"]),
    runWpCliForSite(site, ["plugin", "is-active", "redis-cache"]),
    runWpCliForSite(site, ["redis", "status"]),
  ]);

  let redisConnected = false;
  let redisStatusDetail = "";
  // wp redis status düz metin çıktısı: "Status: Connected" veya "Status: Not Connected"
  const statusOutput = (redisStatus.stdout ?? "") + (redisStatus.stderr ?? "");
  if (/status:\s*connected/i.test(statusOutput)) {
    redisConnected = true;
    redisStatusDetail = "connected";
  } else if (statusOutput.trim()) {
    redisStatusDetail = statusOutput.slice(0, 200);
  }

  return NextResponse.json({
    pageCacheActive: lscache.code === 0,
    objectCacheActive: redisPlugin.code === 0,
    redisConnected,
    redisReachable: redisConnected,
    redisStatusDetail,
    redisConfigured: !!(await getRedisConfig()).REDIS_HOST,
  });
}

const actionSchema = z.object({
  action: z.enum(["enable", "clear", "disable"]),
});

/** POST /api/sites/[id]/cache — önbelleği etkinleştir / temizle / devre dışı bırak */
export async function POST(req: Request, { params }: Ctx) {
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
  if (!site?.coolifyServiceId) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  const body = await req.json();
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });

  const { action } = parsed.data;
  const logs: string[] = [];
  const log = (msg: string) => { logs.push(msg); console.log(`[Cache][${site.domain}] ${msg}`); };

  if (action === "enable") {
    const { REDIS_HOST, REDIS_PORT, REDIS_PASS } = await getRedisConfig();
    if (!REDIS_HOST) {
      return NextResponse.json({ error: "SHARED_REDIS_HOST env var tanımlı değil" }, { status: 500 });
    }

    // 0. Bozuk FS_METHOD sabitini düzelt (önceki --raw hatasından kalan) + wp-config yolu
    try {
      const stackInfo = await getHostingStackInfo();
      const sshConn = await connectCoolifyServerSSH(stackInfo!.coolifyServerIp);
      try {
        const { container, docRoot } = await resolveSiteContainer(sshConn, site);
        await sshConn.execCommand(
          `docker exec -u root ${container} sed -i ` +
          `"s/define('FS_METHOD', direct);/define('FS_METHOD', 'direct');/g" ` +
          `${docRoot}/wp-config.php`
        );
        // object-cache.php'yi de temizle (hatalı kurulumdan kalan)
        await sshConn.execCommand(
          `docker exec -u root ${container} rm -f ${docRoot}/wp-content/object-cache.php`
        );
        log("wp-config.php hazırlandı");
      } finally { sshConn.dispose(); }
    } catch { /* zaten sağlıklıysa geç */ }

    // 1. Eski WP Super Cache kalıntısı varsa temizle (bu sunucu OpenLiteSpeed
    // çalıştırıyor — WP Super Cache generic PHP tabanlı, LiteSpeed Cache ise
    // sunucunun native cache modülüyle çalışıp çok daha hızlı/az kaynak kullanır)
    const legacySc = await runWpCliForSite(site, ["plugin", "is-installed", "wp-super-cache"]);
    if (legacySc.code === 0) {
      log("Eski WP Super Cache kaldırılıyor...");
      await runWpCliForSite(site, ["plugin", "deactivate", "wp-super-cache"]).catch(() => {});
      await runWpCliForSite(site, ["plugin", "delete", "wp-super-cache"]).catch(() => {});
      log("WP Super Cache kaldırıldı");
    }

    // 2. LiteSpeed Cache kur ve aktif et — OpenLiteSpeed sunucusu otomatik
    // algılanır, sayfa önbelleği aktivasyon anında VARSAYILAN OLARAK açılır
    // (resmi LSCWP davranışı, ekstra ayar/sabit gerekmiyor)
    log("LiteSpeed Cache kuruluyor...");
    const lscInstall = await runWpCliForSite(site, ["plugin", "install", "litespeed-cache", "--force"]);
    log(lscInstall.code === 0 ? "LiteSpeed Cache indirildi" : `Kurulum: ${lscInstall.stderr || lscInstall.stdout || "sessiz hata"}`);
    const lscActivate = await runWpCliForSite(site, ["plugin", "activate", "litespeed-cache"]);
    log(lscActivate.code === 0 ? "LiteSpeed Cache aktif edildi (sayfa önbelleği varsayılan olarak açık)" : `Aktifleştirme: ${lscActivate.stderr || lscActivate.stdout}`);

    // 3. Redis Object Cache kur ve aktif et
    log("Redis Object Cache kuruluyor...");
    const rcInstall = await runWpCliForSite(site, ["plugin", "install", "redis-cache", "--force"]);
    log(rcInstall.code === 0 ? "Redis Object Cache indirildi" : `Kurulum: ${rcInstall.stderr || rcInstall.stdout || "sessiz hata"}`);
    const rcActivate = await runWpCliForSite(site, ["plugin", "activate", "redis-cache"]);
    log(rcActivate.code === 0 ? "Redis Object Cache aktif edildi" : `Aktifleştirme: ${rcActivate.stderr || rcActivate.stdout}`);

    // 4. wp-config.php sabitleri
    log("wp-config.php güncelleniyor...");
    await runWpCliForSite(site, ["config", "set", "WP_CACHE", "true", "--raw"]);
    await runWpCliForSite(site, ["config", "set", "WP_REDIS_HOST", REDIS_HOST]);
    await runWpCliForSite(site, ["config", "set", "WP_REDIS_PORT", REDIS_PORT, "--raw"]);
    if (REDIS_PASS) await runWpCliForSite(site, ["config", "set", "WP_REDIS_PASSWORD", REDIS_PASS]);
    // Username KULLANMA — Coolify Redis requirepass (ACL değil), username WRONGPASS verir
    await runWpCliForSite(site, ["config", "delete", "WP_REDIS_USERNAME"]).catch(() => {});
    log(`Redis sabitleri yazıldı (host: ${REDIS_HOST})`);

    // 5. Redis Object Cache etkinleştir
    log("Redis Object Cache etkinleştiriliyor...");
    const isRedisActive = await runWpCliForSite(site, ["plugin", "is-active", "redis-cache"]);
    if (isRedisActive.code === 0) {
      const redisEnable = await runWpCliForSite(site, ["redis", "enable"]);
      if (redisEnable.code === 0) {
        log("Redis Object Cache aktif");
      } else if ((redisEnable.stderr + redisEnable.stdout).includes("foreign object cache drop-in")) {
        const upd = await runWpCliForSite(site, ["redis", "update-dropin"]);
        log(upd.code === 0 ? "Redis drop-in güncellendi, Object Cache aktif" : `update-dropin: ${upd.stderr || upd.stdout}`);
      } else {
        log(`Redis enable: ${redisEnable.stderr || redisEnable.stdout}`);
      }
    } else {
      log("redis-cache plugin aktif değil, atlandı");
    }

    log("Önbellekleme sistemi kurulumu tamamlandı (LiteSpeed Cache + Redis Object Cache)");
    await logActivity({ ctx, action: "site.cache.enable", targetType: "site", targetId: id, targetLabel: site.domain });
    return NextResponse.json({ ok: true, logs });
  }

  if (action === "clear") {
    log("Önbellek temizleniyor...");
    const objFlush = await runWpCliForSite(site, ["cache", "flush"]);
    log(objFlush.code === 0 ? "Redis nesne önbelleği temizlendi" : `Object cache: ${objFlush.stderr || objFlush.stdout}`);
    const pageFlush = await runWpCliForSite(site, ["litespeed-purge", "all"]);
    log(pageFlush.code === 0 ? "LiteSpeed sayfa önbelleği temizlendi" : "Sayfa önbelleği atlandı (LiteSpeed Cache aktif değil olabilir)");
    return NextResponse.json({ ok: true, logs });
  }

  if (action === "disable") {
    log("Önbellek devre dışı bırakılıyor...");
    try {
      const stackInfo = await getHostingStackInfo();
      const sshConn = await connectCoolifyServerSSH(stackInfo!.coolifyServerIp);
      try {
        const { container, docRoot } = await resolveSiteContainer(sshConn, site);
        await sshConn.execCommand(`docker exec -u root ${container} rm -f ${docRoot}/wp-content/object-cache.php`);
        log("object-cache.php silindi");
      } finally { sshConn.dispose(); }
    } catch (e) {
      log(`object-cache.php silinemedi: ${e instanceof Error ? e.message : String(e)}`);
    }
    await runWpCliForSite(site, ["redis", "disable"]).catch(() => {});
    await runWpCliForSite(site, ["plugin", "deactivate", "litespeed-cache"]).catch(() => {});
    await runWpCliForSite(site, ["config", "set", "WP_CACHE", "false", "--raw"]).catch(() => {});
    log("Önbellek devre dışı bırakıldı");
    await logActivity({ ctx, action: "site.cache.disable", targetType: "site", targetId: id, targetLabel: site.domain });
    return NextResponse.json({ ok: true, logs });
  }

  return NextResponse.json({ error: "Bilinmeyen işlem" }, { status: 400 });
}
