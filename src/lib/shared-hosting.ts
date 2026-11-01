/**
 * Paylaşımlı Hosting Container (CoolWP "Mini Plesk" Modu) — OpenLiteSpeed
 * ──────────────────────────────────────────────────────────────────────
 * Coolify'da HER site için ayrı container açmak yerine, TEK bir OpenLiteSpeed
 * container'ı içinde N WordPress sitesini barındırır.
 *
 * Neden OpenLiteSpeed (nginx+php-fpm yerine)?
 *   - .htaccess (Apache uyumlu) desteği var — WP eklentileri sorunsuz çalışır
 *   - Kendi PHP işlemcisini (lsphp/LSAPI) içinde barındırır → TEK container
 *   - Native LiteSpeed Cache (LSCache) — WP'ye özel hızlı sayfa önbellekleme
 *
 * VHost ekleme mekanizması (ÖNEMLİ — resmi Docker imajında domain.sh/domainctl.sh
 * YOK, bu yüzden panel doğrudan native OLS config dosyasını düzenliyor):
 *   - `/usr/local/lsws/conf/httpd_config.conf` içinde `vhTemplate docker { ... }`
 *     bloğu var. Bu blok `conf/templates/docker.conf` dosyasını template olarak
 *     kullanıyor (docRoot: /var/www/vhosts/$VH_NAME/html, setUIDMode=2 yani
 *     "DocRoot UID" — PHP işlemi otomatik olarak docroot'un SAHİBİ olan
 *     kullanıcı ile çalışır, ekstra extUser/extGroup config'e gerek yok).
 *   - Yeni bir domain eklemek için `vhTemplate docker { ... }` bloğunun İÇİNE
 *     `member {domain} { vhDomain {domain} }` satırları eklenir + docroot
 *     dizini oluşturulup `www-data:www-data` sahipliğine alınır (WP-CLI de
 *     www-data kullanıcısıyla çalıştığı için sahiplik tutarlı olsun diye).
 *   - Değişiklik sonrası `bin/lswsctrl restart` (graceful, zero-downtime) ile
 *     config yeniden yüklenir. Bu mekanizma SSH üzerinden manuel doğrulandı
 *     (bkz. commit notları) — resmi `ols-docker-env/bin/domain.sh` script'inin
 *     yaptığı işin aynısı, sadece container içinde eksik olan `domainctl.sh`
 *     yerine doğrudan config dosyası düzenleniyor.
 *
 * Mimari:
 *   - TEK container: litespeedtech/openlitespeed imajı (lsphp dahil)
 *   - DB: zaten var olan Shared MySQL container kullanılır (ssh.ts) — OLS'in
 *     kendi database.sh'i KULLANILMAZ, mevcut panel mantığıyla tutarlı kalsın
 *   - Traefik routing: Coolify servisinin docker_compose_raw'ına her yeni
 *     domain için ayrı bir `traefik.http.routers.*` label eklenir, hepsi aynı
 *     OLS servisinin 80 portuna yönlenir. SSL otomatik (Let's Encrypt, Traefik).
 *
 * Bu dosya: stack'i bulma, vhost ekleme/kaldırma, domain routing, yeni site
 * kurma ve MEVCUT bir "coolify" modundaki siteyi bu paylaşımlı container'a
 * taşıma (export/import) akışlarını içerir.
 */

import { NodeSSH } from "node-ssh";
import YAML from "js-yaml";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { resolve4 } from "dns/promises";
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import {
  coolifyFetch,
  redeployService,
  decodeComposeRaw,
  encodeComposeRaw,
  getApplication,
  patchApplication,
  restartApplication,
} from "@/lib/coolify";
import {
  connectCoolifyServerSSH,
  findContainer,
  setupSharedMysqlDatabase,
  siteDbName,
  importDatabaseToContainer,
  exportDatabase,
  exportSiteFiles,
  detectTablePrefix,
  resolveSharedMysqlContainer,
  sanitizeDbId,
  execWithTimeout,
  sftpGetWithTimeout,
  sftpPutWithTimeout,
  type PleskConnection,
} from "@/lib/ssh";
import { runWpCliOnContainer } from "@/lib/wp-cli";
import { getConfig, saveConfig } from "@/lib/config";

const STACK_SETTINGS_KEY = "shared_hosting_stack";
const OLS_TRAEFIK_SERVICE = "coolwp-ols";
// DB dump / dosya arşivleme büyük siteler için uzun sürebilir ama SONSUZA KADAR
// sürmemeli — hem shell seviyesinde (`timeout` binary) hem JS seviyesinde
// (execWithTimeout) çift katmanlı koruma (Faz 21: yedek donması kök neden fix'i).
const EXPORT_TIMEOUT_MS = 60 * 60 * 1000; // 60 dk
/**
 * docker-compose.allinone.yml'deki MySQL servisinin Compose SERVİS ADI (container
 * adı DEĞİL). WP-CLI, openlitespeed container'ının İÇİNDEN mysql'e ağ üzerinden
 * bağlanırken bu STABİL isim kullanılmalı — dinamik container adı (ör.
 * `mysql-{uuid}-{random}`) her redeploy'da değişir ve "Error establishing a
 * database connection" hatasına yol açar. Compose service adları aynı proje
 * ağında her zaman DNS ile çözülür, container yeniden adlandırılsa bile sabittir.
 */
const MYSQL_SERVICE_NAME = "mysql";

export interface HostingStackInfo {
  /** Bu CoolWP all-in-one docker-compose'unun Coolify servis UUID'si */
  serviceUuid: string;
  serverUuid: string;
  coolifyServerIp: string;
  /** OpenLiteSpeed container adı (compose'da "openlitespeed" servis adı) */
  olsContainer: string;
  /** phpMyAdmin için panel üzerinden atanmış domain (varsa) */
  pmaDomain?: string;
  /**
   * Coolify bu kaynağı "Application" (Git repo / Docker Compose build pack) mı
   * yoksa klasik "Service" mi olarak görüyor — domain routing API çağrıları
   * bu tipe göre farklı endpoint kullanır (bkz. detectHostingStackResourceType).
   * Eski kayıtlarda (bu alan eklenmeden önce bağlanmış stack'lerde) olmayabilir,
   * bu durumda ilk kullanımda otomatik tespit edilip kaydedilir.
   */
  resourceType?: "application" | "service";
}

/* ─── Stack persistence (appSettings key-value) ──────────────────────── */

export async function getHostingStackInfo(): Promise<HostingStackInfo | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, STACK_SETTINGS_KEY));
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as HostingStackInfo;
  } catch {
    return null;
  }
}

export async function saveHostingStackInfo(info: HostingStackInfo): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key: STACK_SETTINGS_KEY, value: JSON.stringify(info), updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: JSON.stringify(info), updatedAt: new Date() },
    });
}

/**
 * Stack bilgisini garanti eder. CoolWP "all-in-one" docker-compose.yml
 * Coolify'da TEK bir "Docker Compose" kaynağı olarak deploy edildiği için
 * (kullanıcı manuel import ediyor — panel kendisi yeni bir Coolify servisi
 * OLUŞTURMUYOR), burada sadece appSettings'te kayıtlı bilgiyi okuyoruz.
 * Henüz bağlanmamışsa (ilk kurulum) Ayarlar > Paylaşımlı Hosting sayfasından
 * Coolify servis UUID'si girilip "Bağlan" denmesi gerekir (bkz. connectHostingStack).
 */
export async function ensureHostingStack(): Promise<HostingStackInfo> {
  const existing = await getHostingStackInfo();
  if (!existing) {
    throw new Error(
      "Paylaşımlı Hosting Container henüz bağlanmadı. Önce docker-compose.allinone.yml dosyasını Coolify'a deploy edip, Ayarlar > Paylaşımlı Hosting sayfasından servis UUID'sini girip bağlamanız gerekiyor."
    );
  }
  return existing;
}

/**
 * İlk bağlama: Kullanıcı docker-compose.allinone.yml'i Coolify'da deploy ettikten
 * sonra, o servisin UUID'sini ve sunucu UUID'sini panele kaydeder. Container adları
 * (openlitespeed + bu paket'e ÖZEL "mysql" servisi) otomatik bulunur — böylece
 * WordPress veritabanları için ayrıca dış/legacy bir MySQL container'ı elle
 * girmeye gerek kalmaz, hepsi TEK pakette birlikte gelir.
 */
export async function connectHostingStack(
  serviceUuid: string,
  serverUuid: string,
  coolifyServerIp: string,
  mysql?: { rootPassword: string; user: string; password: string }
): Promise<HostingStackInfo> {
  const ssh = await connectCoolifyServerSSH(coolifyServerIp);
  let olsContainer = "";
  let mysqlContainer = "";
  try {
    for (let i = 0; i < 6; i++) {
      try {
        if (!olsContainer) olsContainer = await findContainer(ssh, serviceUuid, "openlitespeed");
        if (!mysqlContainer) mysqlContainer = await findContainer(ssh, serviceUuid, "mysql");
        if (olsContainer && mysqlContainer) break;
      } catch {
        /* henüz hazır değil */
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
  } finally {
    ssh.dispose();
  }

  if (!olsContainer) {
    throw new Error(
      "OpenLiteSpeed container'ı bulunamadı. docker-compose.allinone.yml içindeki servis adının 'openlitespeed' olduğundan ve servisin RUNNING durumda olduğundan emin olun."
    );
  }
  if (!mysqlContainer) {
    throw new Error(
      "Bu pakete ait 'mysql' container'ı bulunamadı. docker-compose.allinone.yml içindeki servis adının 'mysql' olduğundan ve RUNNING durumda olduğundan emin olun."
    );
  }

  // Bu pakete özel, dedicated MySQL — legacy/dış paylaşımlı MySQL ile KARIŞTIRILMASIN.
  // Veritabanı yönetimi tek pakette, tek yerden yapılabilsin diye ayrı tutuluyor.
  if (mysql) {
    await saveConfig({
      mysqlContainer,
      mysqlRootPassword: mysql.rootPassword,
      mysqlUser: mysql.user,
      mysqlPassword: mysql.password,
    });
  }

  // "Bağlan" formunda girilen coolifyServerIp, SSH bağlantısı için yukarıda zaten
  // kullanıldı (connectCoolifyServerSSH) — ama Ayarlar > SSH sekmesindeki config
  // (cfg.sshHost/sshPort/sshUser) hiç güncellenmiyordu. Bu yüzden Paylaşımlı Hosting
  // "Bağlı" gösterse bile (SSH fiilen çalışıyor demektir), SSH sekmesi boş görünüyordu.
  // Burada eksikse dolduruyoruz (kullanıcı zaten farklı bir değer kaydetmişse dokunmuyoruz).
  const currentCfg = await getConfig();
  await saveConfig({
    sshHost: currentCfg.sshHost || coolifyServerIp,
    sshPort: currentCfg.sshPort || "22",
    sshUser: currentCfg.sshUser || "root",
  });

  const resourceType = await detectHostingStackResourceType(serviceUuid);
  const info: HostingStackInfo = { serviceUuid, serverUuid, coolifyServerIp, olsContainer, resourceType };
  await saveHostingStackInfo(info);
  return info;
}

/**
 * Coolify'da bu UUID bir "Application" mı (Git repo veya "Docker Compose"
 * build pack ile deploy edilmiş — `/applications/{uuid}` endpoint'i) yoksa
 * klasik bir "Service" mi (`/services/{uuid}`) tespit eder. İki endpoint'i de
 * dener, ilk 200 dönen tipi kullanır.
 */
export async function detectHostingStackResourceType(
  serviceUuid: string
): Promise<"application" | "service"> {
  try {
    await getApplication(serviceUuid);
    return "application";
  } catch {
    try {
      await coolifyFetch(`/services/${serviceUuid}`);
      return "service";
    } catch {
      throw new Error(
        `Coolify'da '${serviceUuid}' UUID'sine sahip bir Application veya Service bulunamadı. Servis UUID'sini kontrol edin.`
      );
    }
  }
}

/**
 * Stack'in resourceType'ını garanti eder — eski kayıtlarda (bu alan eklenmeden
 * önce bağlanmış) yoksa tespit edip appSettings'e kalıcı olarak kaydeder.
 */
async function ensureResourceType(stack: HostingStackInfo): Promise<HostingStackInfo> {
  if (stack.resourceType) return stack;
  const resourceType = await detectHostingStackResourceType(stack.serviceUuid);
  const updated = { ...stack, resourceType };
  await saveHostingStackInfo(updated);
  return updated;
}

/**
 * Aynı süreçte eşzamanlı çalışan read-modify-write işlemlerini (OLS
 * httpd_config.conf düzenleme, Coolify compose/docker_compose_domains PATCH)
 * sıraya sokar — iki site aynı anda kurulurken birinin değişikliği diğerinin
 * yazmasıyla EZİLMESİN (kayıp güncelleme).
 */
function createSerialLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  };
}
const withOlsConfigLock = createSerialLock();
const withRoutingLock = createSerialLock();

/** Compose `labels` alanı dizi (["k=v"]) veya map ({k: v}) olabilir — her zaman diziye çevirir. */
function labelsToArray(labels: unknown): string[] {
  if (Array.isArray(labels)) return labels.map(String);
  if (labels && typeof labels === "object") {
    return Object.entries(labels as Record<string, unknown>).map(([k, v]) => `${k}=${v ?? ""}`);
  }
  return [];
}

/** WP-CLI sonucu başarısızsa anlamlı bir hata fırlatır (kritik kurulum adımları için). */
function assertWpCliOk(res: { code: number | null; stdout: string; stderr: string }, label: string): void {
  if (res.code !== 0 && res.code !== null) {
    throw new Error(`${label} başarısız (exit ${res.code}): ${(res.stderr || res.stdout || "bilinmeyen hata").trim().slice(0, 500)}`);
  }
}

function routerName(domain: string): string {
  return "site-" + domain.replace(/[^a-zA-Z0-9]/g, "-").toLowerCase().slice(0, 50);
}

/* ─── "Application" tipi kaynaklar için domain routing (docker_compose_domains) ─
 * Coolify, Git repo/Docker Compose build pack ile deploy edilen "Application"
 * kaynaklarında domain ataması için compose dosyasına Traefik label enjekte
 * ETMEZ — bunun yerine ayrı bir `docker_compose_domains` alanı kullanır:
 *   { "{compose_service_adi}": { "domain": "https://a.com,https://b.com" } }
 * (JSON string olarak döner, virgülle ayrılmış çoklu domain destekler).
 */
type ComposeDomainsMap = Record<string, { domain?: string; [k: string]: unknown }>;

function parseComposeDomains(raw: unknown): ComposeDomainsMap {
  if (!raw) return {};
  if (typeof raw === "object") return raw as ComposeDomainsMap;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as ComposeDomainsMap;
    } catch {
      return {};
    }
  }
  return {};
}

function parseDomainList(raw?: string): string[] {
  if (!raw) return [];
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

/**
 * Coolify'ın `PATCH /applications/{uuid}` validasyonu her `docker_compose_domains`
 * girdisi için `name` alanını ZORUNLU tutuyor (`{key}.name field is required`),
 * GET response'ta bu alan olmasa bile. Servis adı (key) ile eşleşen `name`
 * her zaman garanti edilir — hem yeni eklenen hem DEĞİŞMEMİŞ girdiler için.
 */
function withRequiredNames(domainsMap: ComposeDomainsMap): ComposeDomainsMap {
  const result: ComposeDomainsMap = {};
  for (const [key, entry] of Object.entries(domainsMap)) {
    result[key] = { ...entry, name: key };
  }
  return result;
}

/**
 * Coolify, docker-compose servislerini her redeploy'da YENİ bir container adı
 * ile (farklı suffix/timestamp) yeniden oluşturabiliyor — bu yüzden bağlanma
 * anında bulunup kaydedilen `olsContainer` adı zamanla geçersizleşebilir
 * ("No such container" hatası). Kullanmadan önce container'ın hâlâ RUNNING
 * olduğunu kontrol eder, değilse canlı olarak yeniden bulur ve günceller.
 */
export async function resolveOlsContainer(ssh: NodeSSH, stack: HostingStackInfo): Promise<string> {
  const check = await ssh.execCommand(`docker inspect -f '{{.State.Running}}' ${stack.olsContainer} 2>/dev/null`);
  if (check.code === 0 && check.stdout.trim() === "true") return stack.olsContainer;

  const fresh = await findContainer(ssh, stack.serviceUuid, "openlitespeed");
  if (fresh && fresh !== stack.olsContainer) {
    await saveHostingStackInfo({ ...stack, olsContainer: fresh }).catch(() => {});
  }
  return fresh;
}

/** OLS'te bir domain için doküman kök yolu */
export function olsDocRoot(domain: string): string {
  return `/var/www/vhosts/${domain}/html`;
}

/* ─── Paylaşımlı Hosting Container — Yedekleme (Backup/Restore) ────────────
 * ÖNEMLİ: backup-engine.ts / restore-engine.ts eskiden `exportDatabaseFromContainer`/
 * `exportFilesFromContainer` (ssh.ts) fonksiyonlarını kullanıyordu — bunlar
 * "her site kendi 'wordpress' container'ında" (eski Coolify-per-site mimarisi)
 * varsayımıyla yazılmıştı: `findContainer(ssh, serviceUuid, "wordpress")` ile
 * container arıyor, DB bilgilerini o container'ın WORDPRESS_DB_* env'inden
 * okuyordu. Paylaşımlı Hosting Container modunda böyle bir container YOK —
 * tüm siteler TEK `openlitespeed` container'ında `/var/www/vhosts/{domain}/html`
 * altında yaşıyor, DB bilgileri de container env'inde değil paylaşılan MySQL
 * config'inde (`cfg.mysqlUser`/`mysqlPassword`) + `site.dbName` kolonunda.
 * Bu yüzden shared mod için ayrı, domain-farkında export/import fonksiyonları
 * gerekiyordu (aynı `resolveSiteContainer`/`runWpCliForSite` pattern'i — bkz.
 * site-wp-cli.ts).
 */

/** Shared MySQL'den bir sitenin veritabanını dump alıp local dosyaya indirir. */
export async function exportSharedSiteDatabase(
  dbName: string,
  localOutputPath: string,
  onLog?: (message: string) => Promise<void> | void
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const stack = await ensureHostingStack();
  const cfg = await getConfig();
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  const ts = Date.now();
  const serverTempPath = `/tmp/coolwp_db_${ts}.sql`;
  try {
    const mysqlContainer = await resolveSharedMysqlContainer(ssh, stack.serviceUuid);
    const dbUser = (cfg.mysqlUser || process.env.SHARED_MYSQL_USER) ?? "";
    const dbPass = (cfg.mysqlPassword || process.env.SHARED_MYSQL_PASSWORD) ?? "";
    const safeDbUser = sanitizeDbId(dbUser, "DB kullanıcı adı");
    const safeDbName = sanitizeDbId(dbName, "DB adı");
    const escapedDbPass = dbPass.replace(/'/g, "'\\''");
    await safeLog(`Shared MySQL dump başlıyor: ${safeDbName} @ ${mysqlContainer}`);

    const { code, stderr } = await execWithTimeout(
      ssh,
      `timeout 3300s docker exec ` +
      `-e DUMP_USER='${safeDbUser}' ` +
      `-e DUMP_PASS='${escapedDbPass}' ` +
      `-e DUMP_DB='${safeDbName}' ` +
      `${mysqlContainer} ` +
      `sh -c ` +
      `'for c in mariadb-dump mysqldump /usr/bin/mariadb-dump /usr/bin/mysqldump; do ` +
      `command -v "$c" >/dev/null 2>&1 || [ -x "$c" ] || continue; ` +
      `exec "$c" "-u$DUMP_USER" "-p$DUMP_PASS" "$DUMP_DB"; ` +
      `done; echo "dump binary yok (mariadb-dump/mysqldump bulunamadi)" >&2; exit 127' ` +
      `> '${serverTempPath}'`,
      EXPORT_TIMEOUT_MS, "DB dump"
    );
    if (code !== 0 && code !== null) {
      throw new Error(`DB dump başarısız (exit ${code}): ${stderr}`);
    }

    const { stdout: sizeOut } = await ssh.execCommand(
      `stat -c%s '${serverTempPath}' 2>/dev/null || wc -c < '${serverTempPath}'`
    );
    const sizeBytes = parseInt(sizeOut.trim()) || 0;
    if (sizeBytes === 0) {
      throw new Error("DB dump boş geldi — shared MySQL container'ının çalışıp çalışmadığını kontrol edin");
    }
    await safeLog(`Dump: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB — indiriliyor`);
    await sftpGetWithTimeout(ssh, localOutputPath, serverTempPath, EXPORT_TIMEOUT_MS, "DB dump indirme",
      (pct) => safeLog(`İndirme ilerlemesi: %${pct}`));
    await safeLog("DB dump indirildi");
  } finally {
    await ssh.execCommand(`rm -f '${serverTempPath}'`).catch(() => {});
    ssh.dispose();
  }
}

/** OLS container'ından bir domain'in doküman kökünü (tüm WP kurulumu) arşivleyip indirir. */
export async function exportSharedSiteFiles(
  domain: string,
  localOutputPath: string,
  onLog?: (message: string) => Promise<void> | void
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const stack = await ensureHostingStack();
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  const ts = Date.now();
  const serverTempPath = `/tmp/coolwp_files_${ts}.tar.gz`;
  const docRoot = olsDocRoot(domain);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);
    await safeLog(`OLS container: ${olsContainer}, docroot: ${docRoot}`);
    await safeLog("Site dizini arşivleniyor...");

    // tar exit kodları: 0=başarı, 1=uyarı (aktif site için normal), >=2=fatal
    const { code, stderr } = await execWithTimeout(
      ssh,
      `timeout 3300s docker exec ${olsContainer} tar -czf - -C '${docRoot}' . 2>/tmp/tar_warn_${ts}.txt > '${serverTempPath}'; ` +
      `TAR_EXIT=$?; [ $TAR_EXIT -le 1 ] && exit 0 || exit $TAR_EXIT`,
      EXPORT_TIMEOUT_MS, "Dosya arşivleme"
    );
    // tar stderr'i dosyaya yönlendirildiği için hata durumunda da (önce) okunmalı —
    // aksi halde hata mesajı boş kalıyor ve uyarı dosyası /tmp'de sızıyordu.
    const { stdout: tarWarn } = await ssh.execCommand(`cat /tmp/tar_warn_${ts}.txt 2>/dev/null; rm -f /tmp/tar_warn_${ts}.txt`);
    if (code !== 0 && code !== null) {
      throw new Error(`Dosya arşivleme hatası (exit ${code}): ${(stderr || tarWarn).trim().slice(0, 500)}`);
    }
    if (tarWarn.trim()) {
      await safeLog(`tar uyarısı (kritik değil): ${tarWarn.trim().slice(0, 200)}`);
    }

    const { stdout: sizeOut } = await ssh.execCommand(
      `stat -c%s '${serverTempPath}' 2>/dev/null || wc -c < '${serverTempPath}'`
    );
    const sizeBytes = parseInt(sizeOut.trim()) || 0;
    if (sizeBytes === 0) {
      throw new Error(`Dosya arşivi boş geldi — vhost dizini kontrol edin: ${docRoot}`);
    }
    await safeLog(`Dosya arşivi: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB — indiriliyor`);
    await sftpGetWithTimeout(ssh, localOutputPath, serverTempPath, EXPORT_TIMEOUT_MS, "Dosya arşivi indirme",
      (pct) => safeLog(`İndirme ilerlemesi: %${pct}`));
    await safeLog("Dosya arşivi indirildi");
  } finally {
    await ssh.execCommand(`rm -f '${serverTempPath}'`).catch(() => {});
    ssh.dispose();
  }
}

/** Local bir SQL dump'ı shared MySQL'deki hedef veritabanına geri yükler. */
export async function importSharedSiteDatabase(
  dbName: string,
  localSqlPath: string,
  onLog?: (message: string) => Promise<void> | void
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const stack = await ensureHostingStack();
  const cfg = await getConfig();
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  const remoteTempPath = `/tmp/coolwp_restore_db_${Date.now()}.sql`;
  try {
    const mysqlContainer = await resolveSharedMysqlContainer(ssh, stack.serviceUuid);
    const dbUser = (cfg.mysqlUser || process.env.SHARED_MYSQL_USER) ?? "";
    const dbPass = (cfg.mysqlPassword || process.env.SHARED_MYSQL_PASSWORD) ?? "";
    const safeDbUser = sanitizeDbId(dbUser, "DB kullanıcı adı");
    const safeDbName = sanitizeDbId(dbName, "DB adı");
    const escapedDbPass = dbPass.replace(/'/g, "'\\''");

    await safeLog(`SQL dosyası sunucuya yükleniyor: ${remoteTempPath}`);
    await sftpPutWithTimeout(ssh, localSqlPath, remoteTempPath, EXPORT_TIMEOUT_MS, "SQL yükleme",
      (pct) => safeLog(`Yükleme ilerlemesi: %${pct}`));
    await safeLog(`Shared MySQL import: ${safeDbName} @ ${mysqlContainer}`);

    const { code, stdout, stderr } = await ssh.execCommand(
      `sed -e '/^CREATE DATABASE/d' -e '/^DROP DATABASE/d' -e '/^USE /d' -e '/^-- Current Database/d' '${remoteTempPath}' ` +
      `| timeout 1800s docker exec -i ` +
      `-e CLIENT_USER='${safeDbUser}' ` +
      `-e CLIENT_PASS='${escapedDbPass}' ` +
      `-e CLIENT_DB='${safeDbName}' ` +
      `${mysqlContainer} ` +
      `sh -c 'for c in mariadb mysql /usr/bin/mariadb /usr/bin/mysql; do ` +
      `command -v "$c" >/dev/null 2>&1 || [ -x "$c" ] || continue; ` +
      `exec "$c" "-u$CLIENT_USER" "-p$CLIENT_PASS" "$CLIENT_DB"; ` +
      `done; echo "COOLWP: mysql client not found" >&2; exit 127'`
    );
    if (code !== 0 && code !== null) {
      throw new Error(`DB import hatası (exit ${code}): ${(stderr || stdout || "bilinmeyen hata").trim()}`);
    }
    if (stderr && !stderr.toLowerCase().includes("warning")) {
      throw new Error(`DB import hatası: ${stderr.trim()}`);
    }
    await safeLog("DB import tamamlandı");
  } finally {
    await ssh.execCommand(`rm -f '${remoteTempPath}'`).catch(() => {});
    ssh.dispose();
  }
}

/** Local bir tar.gz arşivini OLS container'ındaki domain docroot'una geri yükler. */
export async function importSharedSiteFiles(
  domain: string,
  localTarPath: string,
  onLog?: (message: string) => Promise<void> | void
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const stack = await ensureHostingStack();
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  const ts = Date.now();
  const remoteTempPath = `/tmp/coolwp_restore_files_${ts}.tar.gz`;
  const docRoot = olsDocRoot(domain);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);
    await safeLog(`Arşiv dosyası sunucuya yükleniyor: ${remoteTempPath}`);
    await sftpPutWithTimeout(ssh, localTarPath, remoteTempPath, EXPORT_TIMEOUT_MS, "Arşiv yükleme",
      (pct) => safeLog(`Yükleme ilerlemesi: %${pct}`));

    const copyRes = await ssh.execCommand(
      `timeout 120s docker cp '${remoteTempPath}' ${olsContainer}:/tmp/coolwp_restore_files.tar.gz`
    );
    if (copyRes.code !== 0 && copyRes.code !== null) {
      throw new Error(`Dosya kopyalama hatası (exit ${copyRes.code}): ${(copyRes.stderr || copyRes.stdout || "").trim()}`);
    }
    await safeLog("Arşiv container içine kopyalandı");

    const extractRes = await ssh.execCommand(
      `docker exec -u 0 ${olsContainer} sh -lc "mkdir -p '${docRoot}' && tar -xzf /tmp/coolwp_restore_files.tar.gz -C '${docRoot}' --overwrite && rm -f /tmp/coolwp_restore_files.tar.gz"`
    );
    if (extractRes.code !== 0 && extractRes.code !== null) {
      throw new Error(`Dosya açma hatası (exit ${extractRes.code}): ${(extractRes.stderr || extractRes.stdout || "").trim()}`);
    }
    await safeLog("Arşiv açıldı — izinler düzeltiliyor");

    const fixPermsRes = await ssh.execCommand(
      `docker exec -u 0 ${olsContainer} sh -lc ` +
      `"find '${docRoot}' -type d -exec chmod 755 {} + && ` +
      `find '${docRoot}' -type f -exec chmod 644 {} + && ` +
      `chown -R www-data:www-data '${docRoot}'"`
    );
    if (fixPermsRes.code !== 0 && fixPermsRes.code !== null) {
      await safeLog(`İzin düzeltme uyarısı (kritik değil): ${(fixPermsRes.stderr || fixPermsRes.stdout || "").trim()}`);
    } else {
      await safeLog("Dosya izinleri ve sahiplik düzeltildi (755/644, www-data)");
    }

    await safeLog("Dosya import tamamlandı");
  } finally {
    await ssh.execCommand(`rm -f '${remoteTempPath}'`).catch(() => {});
    ssh.dispose();
  }
}

/* ─── OLS vhost ekleme / kaldırma (native config — bkz. dosya başındaki not) ─
 * Resmi litespeedtech/openlitespeed imajında domain.sh/domainctl.sh YOK.
 * Bunun yerine httpd_config.conf'taki `vhTemplate docker { ... }` bloğuna
 * doğrudan `member {domain} { vhDomain {domain} }` satırı ekleniyor/siliniyor.
 * Bu yaklaşım SSH ile canlı sunucuda manuel doğrulandı.
 */

const OLS_HTTPD_CONFIG_PATH = "/usr/local/lsws/conf/httpd_config.conf";
const OLS_VHTEMPLATE_NAME = "docker";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function readOlsHttpdConfig(ssh: NodeSSH, olsContainer: string): Promise<string> {
  const res = await ssh.execCommand(`docker exec ${olsContainer} cat ${OLS_HTTPD_CONFIG_PATH}`);
  if (res.code !== 0) {
    throw new Error(`OLS httpd_config.conf okunamadı: ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

async function writeOlsHttpdConfig(ssh: NodeSSH, olsContainer: string, content: string): Promise<void> {
  const b64 = Buffer.from(content, "utf-8").toString("base64");
  // Önce geçici dosyaya çöz, başarılıysa üzerine yaz — `base64 -d > conf` doğrudan
  // yapılırsa çözme hatasında httpd_config.conf BOŞALIP web sunucusu çöküyordu.
  // (`cat tmp > conf` ile orijinal dosyanın sahipliği/izinleri korunur.)
  const tmp = `/tmp/coolwp_httpd_config_${Date.now()}.conf`;
  const res = await ssh.execCommand(
    `echo '${b64}' | docker exec -i -u 0 ${olsContainer} sh -c "base64 -d > ${tmp} && [ -s ${tmp} ] && cat ${tmp} > ${OLS_HTTPD_CONFIG_PATH}; rc=\\$?; rm -f ${tmp}; exit \\$rc"`
  );
  if (res.code !== 0 && res.code !== null) {
    throw new Error(`OLS httpd_config.conf yazılamadı: ${res.stderr || res.stdout}`);
  }
}

/** `vhTemplate docker { ... }` bloğunun kapanış parantezinin hemen ÖNÜNE yeni member ekler. */
function insertVhTemplateMember(config: string, domain: string): string {
  const headerRegex = new RegExp(`vhTemplate\\s+${OLS_VHTEMPLATE_NAME}\\s*\\{`);
  const headerMatch = config.match(headerRegex);
  if (!headerMatch || headerMatch.index === undefined) {
    throw new Error(`httpd_config.conf içinde 'vhTemplate ${OLS_VHTEMPLATE_NAME}' bloğu bulunamadı`);
  }
  let depth = 1;
  let i = headerMatch.index + headerMatch[0].length;
  for (; i < config.length; i++) {
    if (config[i] === "{") depth++;
    else if (config[i] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  if (depth !== 0) {
    throw new Error(`httpd_config.conf 'vhTemplate ${OLS_VHTEMPLATE_NAME}' bloğu düzgün kapanmamış`);
  }
  const memberBlock = `\n  member ${domain} {\n    vhDomain              ${domain}\n  }\n`;
  return config.slice(0, i) + memberBlock + config.slice(i);
}

/** Belirtilen domain için `member { ... }` bloğunu (varsa) siler. */
function removeVhTemplateMember(config: string, domain: string): string {
  const memberRegex = new RegExp(`\\n?[ \\t]*member\\s+${escapeRegExp(domain)}\\s*\\{[^}]*\\}\\n?`, "g");
  return config.replace(memberRegex, "\n");
}

async function addOlsVhost(ssh: NodeSSH, olsContainer: string, domain: string): Promise<void> {
  const mkdirRes = await ssh.execCommand(
    `docker exec -u 0 ${olsContainer} sh -c "mkdir -p '/var/www/vhosts/${domain}/html' '/var/www/vhosts/${domain}/logs' && chown -R www-data:www-data '/var/www/vhosts/${domain}'"`
  );
  if (mkdirRes.code !== 0 && mkdirRes.code !== null) {
    throw new Error(`OLS vhost dizini oluşturma hatası (${domain}): ${mkdirRes.stderr || mkdirRes.stdout}`);
  }

  await withOlsConfigLock(async () => {
    const config = await readOlsHttpdConfig(ssh, olsContainer);
    const alreadyMember = new RegExp(`member\\s+${escapeRegExp(domain)}\\s*\\{`).test(config);
    if (!alreadyMember) {
      const updated = insertVhTemplateMember(config, domain);
      await writeOlsHttpdConfig(ssh, olsContainer, updated);
    }
  });

  const restartRes = await ssh.execCommand(`docker exec -u 0 ${olsContainer} /usr/local/lsws/bin/lswsctrl restart`);
  if (restartRes.code !== 0 && restartRes.code !== null) {
    throw new Error(`OLS vhost oluşturuldu ama web sunucusu yeniden başlatılamadı (${domain}): ${restartRes.stderr || restartRes.stdout}`);
  }
}

async function removeOlsVhost(ssh: NodeSSH, olsContainer: string, domain: string): Promise<void> {
  try {
    const changed = await withOlsConfigLock(async () => {
      const config = await readOlsHttpdConfig(ssh, olsContainer);
      const updated = removeVhTemplateMember(config, domain);
      if (updated === config) return false;
      await writeOlsHttpdConfig(ssh, olsContainer, updated);
      return true;
    });
    if (changed) {
      await ssh.execCommand(`docker exec -u 0 ${olsContainer} /usr/local/lsws/bin/lswsctrl restart`);
    }
  } catch (e) {
    console.error(`OLS vhost kaldırma uyarısı (${domain}):`, e);
  }
}

/* ─── Traefik domain routing (Coolify servis label patch veya docker_compose_domains) ── */

export async function addDomainRouting(stack: HostingStackInfo, domain: string): Promise<void> {
  return withRoutingLock(() => addDomainRoutingImpl(stack, domain));
}

async function addDomainRoutingImpl(stack: HostingStackInfo, domain: string): Promise<void> {
  const resolved = await ensureResourceType(stack);

  if (resolved.resourceType === "application") {
    const app = await getApplication<{ docker_compose_domains?: unknown }>(resolved.serviceUuid);
    const domainsMap = parseComposeDomains(app.docker_compose_domains);
    const entry = domainsMap.openlitespeed ?? {};
    const list = parseDomainList(entry.domain as string | undefined);
    const target = `https://${domain}`;
    if (!list.includes(target)) list.push(target);
    domainsMap.openlitespeed = { ...entry, domain: list.join(",") };
    await patchApplication(resolved.serviceUuid, { docker_compose_domains: withRequiredNames(domainsMap) });
    // instant_deploy KULLANILMIYOR — bu Application'ı yeniden BUILD ederdi
    // (kaynak koddan tekrar derleme, host'u ağır şekilde yorar, uzun sürer).
    // restartApplication SADECE container'ları güncel image ile yeniden
    // oluşturur (rebuild yok), yeni docker_compose_domains'i uygular.
    await restartApplication(resolved.serviceUuid);
    return;
  }

  const serviceUuid = resolved.serviceUuid;
  const svcData = await coolifyFetch<{ docker_compose_raw?: string }>(`/services/${serviceUuid}`);
  const raw = svcData.docker_compose_raw ?? "";
  if (!raw) throw new Error("Hosting stack docker_compose_raw boş");

  const { yaml, wasBase64 } = decodeComposeRaw(raw);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const compose = YAML.load(yaml) as Record<string, any>;
  const olsSvc = compose?.services?.openlitespeed;
  if (!olsSvc) throw new Error("Compose'da openlitespeed servisi bulunamadı");

  const labels: string[] = labelsToArray(olsSvc.labels);
  const rName = routerName(domain);

  if (labels.some((l: string) => l.includes(`routers.${rName}.rule=`))) {
    // Zaten ekli — ama yine de servisi yeniden başlat (retry senaryosu: DNS
    // sonradan düzeldiyse Traefik'in ACME'yi yeniden denemesi için gerekli,
    // bkz. /api/sites/[id]/ssl/retry). "application" tipindeki dallar zaten
    // bu davranışı gösteriyor, tutarlılık için burada da uygulanıyor.
    await redeployService(serviceUuid);
    return;
  }

  labels.push(
    `traefik.http.routers.${rName}.rule=Host(\`${domain}\`)`,
    `traefik.http.routers.${rName}.entrypoints=https`,
    `traefik.http.routers.${rName}.tls=true`,
    `traefik.http.routers.${rName}.tls.certresolver=letsencrypt`,
    `traefik.http.routers.${rName}.service=${OLS_TRAEFIK_SERVICE}`
  );
  olsSvc.labels = labels;

  const newYaml = YAML.dump(compose, { indent: 2 });
  await coolifyFetch(`/services/${serviceUuid}`, {
    method: "PATCH",
    body: JSON.stringify({ docker_compose_raw: encodeComposeRaw(newYaml, wasBase64) }),
  });
  await redeployService(serviceUuid);
}

/**
 * SSL Yeniden Dene (Faz 25) — domain'in DNS'te sunucunun gerçek IP'sine işaret
 * edip etmediğini kontrol eder. Sonradan (site oluşturulduktan/DNS
 * ayarlanmadan önce) DNS eklenen sitelerde Let's Encrypt ACME HTTP-01
 * doğrulaması ilk denemede DNS henüz yayılmadığı için başarısız olur ve
 * Traefik bunu otomatik tekrar denemez — bu yüzden retry ÖNCESİ DNS'in
 * gerçekten doğru IP'ye işaret ettiğini doğrulamak gerekir (aksi halde
 * gereksiz bir restart daha yapılıp yine başarısız olunur).
 */
export interface DnsCheckResult {
  resolvedIps: string[];
  expectedIp: string;
  matches: boolean;
  error?: string;
}

export async function checkDomainDns(domain: string, expectedIp: string): Promise<DnsCheckResult> {
  try {
    const ips = await resolve4(domain);
    return { resolvedIps: ips, expectedIp, matches: ips.includes(expectedIp) };
  } catch (e) {
    return { resolvedIps: [], expectedIp, matches: false, error: e instanceof Error ? e.message : "DNS çözümlenemedi" };
  }
}

/**
 * phpMyAdmin servisine panel üzerinden domain ataması yapar. Daha önce atanmış
 * bir domain varsa yenisiyle DEĞİŞTİRİLİR (append değil — PMA'ya tek domain yeter).
 * Servis adı docker-compose.allinone.yml'de "phpmyadmin" olarak sabit.
 */
const PMA_TRAEFIK_SERVICE = "coolwp-pma";

export async function setPhpMyAdminDomain(stack: HostingStackInfo, domain: string): Promise<void> {
  return withRoutingLock(() => setPhpMyAdminDomainImpl(stack, domain));
}

async function setPhpMyAdminDomainImpl(stack: HostingStackInfo, domain: string): Promise<void> {
  const resolved = await ensureResourceType(stack);

  if (resolved.resourceType === "application") {
    const app = await getApplication<{ docker_compose_domains?: unknown }>(resolved.serviceUuid);
    const domainsMap = parseComposeDomains(app.docker_compose_domains);
    domainsMap.phpmyadmin = { ...(domainsMap.phpmyadmin ?? {}), domain: `https://${domain}` };
    await patchApplication(resolved.serviceUuid, { docker_compose_domains: withRequiredNames(domainsMap) });
    await restartApplication(resolved.serviceUuid);
  } else {
    const serviceUuid = resolved.serviceUuid;
    const svcData = await coolifyFetch<{ docker_compose_raw?: string }>(`/services/${serviceUuid}`);
    const raw = svcData.docker_compose_raw ?? "";
    if (!raw) throw new Error("Hosting stack docker_compose_raw boş");

    const { yaml, wasBase64 } = decodeComposeRaw(raw);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const compose = YAML.load(yaml) as Record<string, any>;
    const pmaSvc = compose?.services?.phpmyadmin;
    if (!pmaSvc) throw new Error("Compose'da phpmyadmin servisi bulunamadı");

    const labels: string[] = labelsToArray(pmaSvc.labels).filter(
      (l: string) => !l.includes(`routers.${PMA_TRAEFIK_SERVICE}.`) && !l.includes(`services.${PMA_TRAEFIK_SERVICE}.`)
    );

    labels.push(
      "traefik.enable=true",
      `traefik.http.routers.${PMA_TRAEFIK_SERVICE}.rule=Host(\`${domain}\`)`,
      `traefik.http.routers.${PMA_TRAEFIK_SERVICE}.entrypoints=https`,
      `traefik.http.routers.${PMA_TRAEFIK_SERVICE}.tls=true`,
      `traefik.http.routers.${PMA_TRAEFIK_SERVICE}.tls.certresolver=letsencrypt`,
      `traefik.http.routers.${PMA_TRAEFIK_SERVICE}.service=${PMA_TRAEFIK_SERVICE}`,
      `traefik.http.services.${PMA_TRAEFIK_SERVICE}.loadbalancer.server.port=80`
    );
    pmaSvc.labels = labels;

    const newYaml = YAML.dump(compose, { indent: 2 });
    await coolifyFetch(`/services/${serviceUuid}`, {
      method: "PATCH",
      body: JSON.stringify({ docker_compose_raw: encodeComposeRaw(newYaml, wasBase64) }),
    });
    await redeployService(serviceUuid);
  }

  await saveHostingStackInfo({ ...resolved, pmaDomain: domain });
}

export async function removeDomainRouting(stack: HostingStackInfo, domain: string): Promise<void> {
  return withRoutingLock(() => removeDomainRoutingImpl(stack, domain));
}

async function removeDomainRoutingImpl(stack: HostingStackInfo, domain: string): Promise<void> {
  const resolved = await ensureResourceType(stack);

  if (resolved.resourceType === "application") {
    const app = await getApplication<{ docker_compose_domains?: unknown }>(resolved.serviceUuid);
    const domainsMap = parseComposeDomains(app.docker_compose_domains);
    const entry = domainsMap.openlitespeed;
    if (!entry) return;
    const target = `https://${domain}`;
    const list = parseDomainList(entry.domain as string | undefined).filter((d) => d !== target);
    domainsMap.openlitespeed = { ...entry, domain: list.join(",") };
    await patchApplication(resolved.serviceUuid, { docker_compose_domains: withRequiredNames(domainsMap) });
    await restartApplication(resolved.serviceUuid);
    return;
  }

  const serviceUuid = resolved.serviceUuid;
  const svcData = await coolifyFetch<{ docker_compose_raw?: string }>(`/services/${serviceUuid}`);
  const raw = svcData.docker_compose_raw ?? "";
  if (!raw) return;

  const { yaml, wasBase64 } = decodeComposeRaw(raw);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const compose = YAML.load(yaml) as Record<string, any>;
  const olsSvc = compose?.services?.openlitespeed;
  if (!olsSvc?.labels) return;

  const rName = routerName(domain);
  olsSvc.labels = labelsToArray(olsSvc.labels).filter((l) => !l.includes(`routers.${rName}.`));

  const newYaml = YAML.dump(compose, { indent: 2 });
  await coolifyFetch(`/services/${serviceUuid}`, {
    method: "PATCH",
    body: JSON.stringify({ docker_compose_raw: encodeComposeRaw(newYaml, wasBase64) }),
  });
  await redeployService(serviceUuid);
}

/**
 * Bir domaini routing'den çıkarıp yenisini ekler — TEK PATCH + TEK restart
 * (iki ayrı çağrı yerine, container'lar sadece bir kez yeniden oluşturulur).
 */
export async function replaceDomainRouting(
  stack: HostingStackInfo,
  oldDomain: string,
  newDomain: string
): Promise<void> {
  return withRoutingLock(() => replaceDomainRoutingImpl(stack, oldDomain, newDomain));
}

async function replaceDomainRoutingImpl(
  stack: HostingStackInfo,
  oldDomain: string,
  newDomain: string
): Promise<void> {
  const resolved = await ensureResourceType(stack);

  if (resolved.resourceType === "application") {
    const app = await getApplication<{ docker_compose_domains?: unknown }>(resolved.serviceUuid);
    const domainsMap = parseComposeDomains(app.docker_compose_domains);
    const entry = domainsMap.openlitespeed ?? {};
    const oldTarget = `https://${oldDomain}`;
    const newTarget = `https://${newDomain}`;
    const list = parseDomainList(entry.domain as string | undefined).filter((d) => d !== oldTarget);
    if (!list.includes(newTarget)) list.push(newTarget);
    domainsMap.openlitespeed = { ...entry, domain: list.join(",") };
    await patchApplication(resolved.serviceUuid, { docker_compose_domains: withRequiredNames(domainsMap) });
    await restartApplication(resolved.serviceUuid);
    return;
  }

  // Legacy "Service" tipi: eski router label'larını sil + yenilerini ekle (tek PATCH)
  const serviceUuid = resolved.serviceUuid;
  const svcData = await coolifyFetch<{ docker_compose_raw?: string }>(`/services/${serviceUuid}`);
  const raw = svcData.docker_compose_raw ?? "";
  if (!raw) throw new Error("Hosting stack docker_compose_raw boş");

  const { yaml, wasBase64 } = decodeComposeRaw(raw);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const compose = YAML.load(yaml) as Record<string, any>;
  const olsSvc = compose?.services?.openlitespeed;
  if (!olsSvc) throw new Error("Compose'da openlitespeed servisi bulunamadı");

  const oldName = routerName(oldDomain);
  const newName = routerName(newDomain);
  let labels: string[] = labelsToArray(olsSvc.labels).filter(
    (l: string) => !l.includes(`routers.${oldName}.`)
  );
  if (!labels.some((l) => l.includes(`routers.${newName}.rule=`))) {
    labels = labels.concat([
      `traefik.http.routers.${newName}.rule=Host(\`${newDomain}\`)`,
      `traefik.http.routers.${newName}.entrypoints=https`,
      `traefik.http.routers.${newName}.tls=true`,
      `traefik.http.routers.${newName}.tls.certresolver=letsencrypt`,
      `traefik.http.routers.${newName}.service=${OLS_TRAEFIK_SERVICE}`,
    ]);
  }
  olsSvc.labels = labels;

  const newYaml = YAML.dump(compose, { indent: 2 });
  await coolifyFetch(`/services/${serviceUuid}`, {
    method: "PATCH",
    body: JSON.stringify({ docker_compose_raw: encodeComposeRaw(newYaml, wasBase64) }),
  });
  await redeployService(serviceUuid);
}

/* ─── Mevcut sitenin domainini değiştirme (uçtan uca) ─────────────────── */

/**
 * Var olan bir WordPress sitesinin domainini değiştirir:
 *  1. Docroot dizini taşınır (/var/www/vhosts/{eski} → /{yeni})
 *  2. OLS vhost member'ı güncellenir (tek config yazma + tek graceful restart)
 *  3. WP veritabanındaki TÜM URL'ler `wp search-replace` ile güncellenir
 *  4. Traefik routing eski domainden yenisine geçirilir (SSL otomatik)
 *
 * NOT: search-replace, Coolify restart'ından ÖNCE yapılır — restart sonrası
 * container adı değişebileceği için açık SSH oturumundaki referans bayatlamasın.
 */
export async function changeSiteDomainInSharedStack(
  oldDomain: string,
  newDomain: string,
  onLog?: (msg: string) => Promise<void> | void
): Promise<void> {
  const log = async (m: string) => { try { await onLog?.(m); } catch {} };
  const stack = await ensureHostingStack();

  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);

    // 1. Docroot dizinini taşı
    const mv = await ssh.execCommand(
      `docker exec -u 0 ${olsContainer} sh -c "if [ -d '/var/www/vhosts/${oldDomain}' ] && [ ! -e '/var/www/vhosts/${newDomain}' ]; then mv '/var/www/vhosts/${oldDomain}' '/var/www/vhosts/${newDomain}'; fi; mkdir -p '/var/www/vhosts/${newDomain}/html' '/var/www/vhosts/${newDomain}/logs' && chown -R www-data:www-data '/var/www/vhosts/${newDomain}'"`
    );
    if (mv.code !== 0 && mv.code !== null) {
      throw new Error(`Site dosyaları taşınamadı: ${mv.stderr || mv.stdout}`);
    }
    await log(`Dosyalar taşındı: /var/www/vhosts/${newDomain}`);

    // 2. OLS vhost: eski member'ı sil + yenisini ekle (tek yazma, tek restart)
    await withOlsConfigLock(async () => {
      let config = await readOlsHttpdConfig(ssh, olsContainer);
      config = removeVhTemplateMember(config, oldDomain);
      if (!new RegExp(`member\\s+${escapeRegExp(newDomain)}\\s*\\{`).test(config)) {
        config = insertVhTemplateMember(config, newDomain);
      }
      await writeOlsHttpdConfig(ssh, olsContainer, config);
    });
    const restartRes = await ssh.execCommand(`docker exec -u 0 ${olsContainer} /usr/local/lsws/bin/lswsctrl restart`);
    if (restartRes.code !== 0 && restartRes.code !== null) {
      throw new Error(`OLS yeniden başlatılamadı: ${restartRes.stderr || restartRes.stdout}`);
    }
    await log(`OpenLiteSpeed vhost güncellendi: ${oldDomain} → ${newDomain}`);

    // 3. Veritabanındaki URL'leri güncelle
    const docRoot = olsDocRoot(newDomain);
    await runWpCliOnContainer(ssh, olsContainer, docRoot, ["option", "update", "home", `https://${newDomain}`]);
    await runWpCliOnContainer(ssh, olsContainer, docRoot, ["option", "update", "siteurl", `https://${newDomain}`]);
    const replacements: Array<[string, string]> = [
      [`https://${oldDomain}`, `https://${newDomain}`],
      [`http://${oldDomain}`, `https://${newDomain}`],
    ];
    // Yeni domain eskisini İÇERİYORSA (ör. site.com → www.site.com) çıplak
    // domain değişimi, önceki adımlarda yazılan yeni URL'leri tekrar eşleyip
    // "www.www.site.com" gibi bozuk değerler üretir — bu durumda atlanır.
    if (!newDomain.includes(oldDomain)) {
      replacements.push([oldDomain, newDomain]);
    }
    for (const [from, to] of replacements) {
      const sr = await runWpCliOnContainer(ssh, olsContainer, docRoot, [
        "search-replace", from, to, "--all-tables", "--skip-columns=guid", "--report-changed-only",
      ]);
      if (sr.code !== 0 && sr.code !== null) {
        await log(`⚠️ search-replace uyarısı (${from}): ${sr.stderr || sr.stdout}`);
      }
    }
    await runWpCliOnContainer(ssh, olsContainer, docRoot, ["cache", "flush"]).catch(() => {});
    await log("Veritabanındaki tüm URL'ler güncellendi (search-replace)");
  } finally {
    ssh.dispose();
  }

  // 4. Traefik routing (tek PATCH + tek restart — SSL otomatik alınır)
  await replaceDomainRouting(stack, oldDomain, newDomain);
  await log(`Traefik routing güncellendi: ${newDomain}`);
}

/* ─── Yeni (sıfırdan) site kurulumu — Paylaşımlı Container'da ─────────── */

export interface ProvisionSharedSiteParams {
  domain: string;
  wpAdminUser: string;
  wpAdminEmail: string;
  wpAdminPassword: string;
  onLog?: (msg: string) => Promise<void> | void;
}

export async function provisionFreshSiteInSharedStack(
  params: ProvisionSharedSiteParams
): Promise<{ dbName: string }> {
  const { domain, wpAdminUser, wpAdminEmail, wpAdminPassword } = params;
  const log = async (m: string) => { try { await params.onLog?.(m); } catch {} };

  const stack = await ensureHostingStack();
  const dbName = siteDbName(domain);
  await log(`Paylaşımlı hosting stack: ${stack.olsContainer}`);

  await setupSharedMysqlDatabase(stack.coolifyServerIp, dbName, log, stack.serviceUuid);

  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);
    await addOlsVhost(ssh, olsContainer, domain);
    await log(`OpenLiteSpeed vhost oluşturuldu: ${domain}`);

    await addDomainRouting(stack, domain);
    await log(`Traefik domain routing eklendi: ${domain}`);

    const cfg = await getConfig();
    const wpUser = cfg.mysqlUser || process.env.SHARED_MYSQL_USER || "mariadwp";
    const wpPass = cfg.mysqlPassword || process.env.SHARED_MYSQL_PASSWORD || "";
    const docRoot = olsDocRoot(domain);

    // Kritik kurulum adımlarının sonucu kontrol ediliyor — önceden WP-CLI hata
    // verse bile akış "başarılı" diye devam edip bozuk bir site kaydı bırakıyordu.
    assertWpCliOk(await runWpCliOnContainer(ssh, olsContainer, docRoot, ["core", "download", "--force"]), "WordPress core indirme");
    await log("WordPress core indirildi");
    assertWpCliOk(await runWpCliOnContainer(ssh, olsContainer, docRoot, [
      "config", "create",
      `--dbname=${dbName}`, `--dbuser=${wpUser}`, `--dbpass=${wpPass}`, `--dbhost=${MYSQL_SERVICE_NAME}`,
      "--force",
    ]), "wp-config.php oluşturma");
    await log("wp-config.php oluşturuldu");
    assertWpCliOk(await runWpCliOnContainer(ssh, olsContainer, docRoot, [
      "core", "install",
      `--url=https://${domain}`, `--title=${domain}`,
      `--admin_user=${wpAdminUser}`, `--admin_password=${wpAdminPassword}`, `--admin_email=${wpAdminEmail}`,
      "--skip-email",
    ]), "WordPress kurulumu");
    await log("WordPress kurulumu tamamlandı");

    // OLS'de pretty permalink'lerin (/%postname%/) çalışması için:
    //  1. Permalink yapısını /%postname%/ olarak ayarla → wp .htaccess kurallarını yazar
    //  2. wp rewrite flush → .htaccess yeniden oluşturulur
    //  3. lswsctrl restart → OLS yeni .htaccess'i yükler
    // Bu adımlar olmadan tüm içerik sayfaları 404 döner.
    await runWpCliOnContainer(ssh, olsContainer, docRoot, [
      "option", "update", "permalink_structure", "/%postname%/",
    ]);
    await runWpCliOnContainer(ssh, olsContainer, docRoot, ["rewrite", "flush", "--hard"]);
    await log("Permalink yapısı ayarlandı ve rewrite kuralları yazıldı");
    // OLS'nin yeni .htaccess'i tanıması için graceful restart
    await ssh.execCommand(`docker exec -u 0 ${olsContainer} /usr/local/lsws/bin/lswsctrl restart`);
    await log("OpenLiteSpeed yeniden başlatıldı (.htaccess yüklendi)");

    return { dbName };
  } finally {
    ssh.dispose();
  }
}

/* ─── Ortak "içe aktarma" adımları (DB import + vhost + dosya + wp-config + routing) ───
 * migratePleskSiteToSharedStack (doğrudan Plesk kaynaklı) tarafından kullanılır.
 */
async function importIntoSharedStack(
  stack: HostingStackInfo,
  domain: string,
  dbDumpPath: string,
  filesDumpPath: string,
  tablePrefix: string,
  log: (m: string) => Promise<void>,
  beforeRouting?: () => Promise<void>
): Promise<{ dbName: string }> {
  const dbName = siteDbName(domain);
  await setupSharedMysqlDatabase(stack.coolifyServerIp, dbName, log, stack.serviceUuid);
  await importDatabaseToContainer(stack.coolifyServerIp, stack.serviceUuid, dbDumpPath, log, dbName);
  await log("Veritabanı paylaşımlı MySQL'e içe aktarıldı");

  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);
    await addOlsVhost(ssh, olsContainer, domain);
    await log(`OpenLiteSpeed vhost oluşturuldu: ${domain}`);
    const docRoot = olsDocRoot(domain);

    assertWpCliOk(await runWpCliOnContainer(ssh, olsContainer, docRoot, ["core", "download", "--force"]), "WordPress core indirme");
    await log("WordPress core dosyaları indirildi");

    const remoteTar = `/tmp/coolwp_shared_${Date.now()}.tar.gz`;
    try {
      await log("wp-content arşivi sunucuya yükleniyor...");
      await sftpPutWithTimeout(ssh, filesDumpPath, remoteTar, EXPORT_TIMEOUT_MS, "wp-content yükleme",
        (pct) => log(`Yükleme ilerlemesi: %${pct}`));
      const cp = await ssh.execCommand(`docker cp '${remoteTar}' ${olsContainer}:/tmp/wpcontent.tar.gz`);
      if (cp.code !== 0 && cp.code !== null) {
        throw new Error(`wp-content container'a kopyalanamadı: ${cp.stderr || cp.stdout}`);
      }
      const extract = await ssh.execCommand(
        `docker exec -u 0 ${olsContainer} sh -lc "tar -xzf /tmp/wpcontent.tar.gz -C ${docRoot} --overwrite && rm -f /tmp/wpcontent.tar.gz && chown -R www-data:www-data ${docRoot} && find ${docRoot} -type d -exec chmod 755 {} + && find ${docRoot} -type f -exec chmod 644 {} +"`
      );
      if (extract.code !== 0 && extract.code !== null) {
        throw new Error(`wp-content içe aktarma hatası: ${extract.stderr || extract.stdout}`);
      }
    } finally {
      // Hata durumunda da sunucudaki geçici arşiv silinsin (önceden sızıyordu)
      await ssh.execCommand(`rm -f '${remoteTar}'`).catch(() => {});
    }
    await log("wp-content dosyaları içe aktarıldı, izinler düzeltildi");

    const cfg = await getConfig();
    const wpUser = cfg.mysqlUser || process.env.SHARED_MYSQL_USER || "mariadwp";
    const wpPass = cfg.mysqlPassword || process.env.SHARED_MYSQL_PASSWORD || "";
    assertWpCliOk(await runWpCliOnContainer(ssh, olsContainer, docRoot, [
      "config", "create",
      `--dbname=${dbName}`, `--dbuser=${wpUser}`, `--dbpass=${wpPass}`, `--dbhost=${MYSQL_SERVICE_NAME}`,
      `--dbprefix=${tablePrefix}`, "--force",
    ]), "wp-config.php oluşturma");
    await log("wp-config.php oluşturuldu");

    if (beforeRouting) await beforeRouting();

    await addDomainRouting(stack, domain);
    await log(`Traefik domain routing eklendi: ${domain}`);

    await new Promise((r) => setTimeout(r, 5000));
    const verify = await runWpCliOnContainer(ssh, olsContainer, docRoot, ["option", "get", "siteurl"]);
    if (verify.code === 0 && verify.stdout.trim()) {
      await log(`✅ Doğrulama başarılı: siteurl = ${verify.stdout.trim()}`);
    } else {
      await log(`⚠️ Doğrulama uyarısı: WP-CLI siteurl okunamadı (${verify.stderr || verify.stdout}). Manuel kontrol gerekebilir.`);
    }

    return { dbName };
  } finally {
    ssh.dispose();
  }
}

/* ─── Plesk'ten DOĞRUDAN Paylaşımlı Container'a taşıma (yeni ana akış) ──── */

export interface MigratePleskSiteParams {
  domain: string;
  plesk: PleskConnection;
  pleskSite: { path: string; dbName: string; dbUser: string; dbPassword: string; dbHost: string };
  onLog: (msg: string) => Promise<void> | void;
}

export async function migratePleskSiteToSharedStack(
  params: MigratePleskSiteParams
): Promise<{ dbName: string }> {
  const { domain, plesk, pleskSite } = params;
  const log = async (m: string) => { try { await params.onLog(m); } catch {} };
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "coolwp-plesk-shared-"));

  try {
    const stack = await ensureHostingStack();
    await log(`Paylaşımlı hosting stack: ${stack.olsContainer}`);

    const tablePrefix = await detectTablePrefix(plesk, pleskSite.path, log);
    await log(`Tablo prefix tespit edildi: ${tablePrefix}`);

    const dbDumpPath = path.join(tempDir, "db.sql");
    await log("Plesk'ten veritabanı dışa aktarılıyor...");
    await exportDatabase(plesk, pleskSite.dbName, pleskSite.dbUser, pleskSite.dbPassword, dbDumpPath, log);
    await log("Veritabanı export tamamlandı");

    const filesDumpPath = path.join(tempDir, "files.tar.gz");
    await log("Plesk'ten wp-content dışa aktarılıyor...");
    await exportSiteFiles(plesk, pleskSite.path, filesDumpPath, log);
    await log("Dosya export tamamlandı");

    return await importIntoSharedStack(stack, domain, dbDumpPath, filesDumpPath, tablePrefix, log);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

/* ─── Site silme (paylaşımlı container'dan temizleme) ──────────────────── */

export async function removeSiteFromSharedStack(domain: string): Promise<void> {
  const stack = await getHostingStackInfo();
  if (!stack) return;
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);
    await removeOlsVhost(ssh, olsContainer, domain);
    await removeDomainRouting(stack, domain);
  } finally {
    ssh.dispose();
  }
}
