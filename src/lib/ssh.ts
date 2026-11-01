import { NodeSSH } from "node-ssh";
import { z } from "zod";
import { getConfig, saveConfig } from "@/lib/config";

export const PleskConnectionSchema = z.object({
  host: z.string().min(1),
  username: z.string().default("root"),
  password: z.string().optional(),
  privateKey: z.string().optional(),
  port: z.number().default(22),
});

export type PleskConnection = z.infer<typeof PleskConnectionSchema>;

/** Tek tırnak bağlamı için shell escape (uzak sunucudan gelen path'ler için) */
function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Docker container adı doğrulaması — config/env'den gelen adın shell'e güvenle verilebilmesi için */
const CONTAINER_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;

export interface WordPressSite {
  domain: string;
  path: string;
  dbName: string;
  dbUser: string;
  dbPassword: string;
  dbHost: string;
}

export async function connectSsh(conn: PleskConnection): Promise<NodeSSH> {
  const ssh = new NodeSSH();
  await ssh.connect({
    host: conn.host,
    username: conn.username,
    password: conn.password,
    privateKey: conn.privateKey,
    port: conn.port,
  });
  return ssh;
}

export async function listWordPressSites(conn: PleskConnection): Promise<WordPressSite[]> {
  const ssh = await connectSsh(conn);
  const sites: WordPressSite[] = [];

  try {
    // Plesk vhost dizinlerini tara
    // maxdepth 5: ana domain (depth 3) + subdomainler (depth 5) için yeterli
    // Örnek:
    //   Ana domain:  /var/www/vhosts/example.com/httpdocs/wp-config.php          (depth 3)
    //   Subdomain:   /var/www/vhosts/example.com/subdomains/blog/httpdocs/wp-config.php (depth 5)
    const { stdout } = await ssh.execCommand(
      "find /var/www/vhosts -maxdepth 5 -name 'wp-config.php' 2>/dev/null"
    );

    const configPaths = stdout.trim().split("\n").filter(Boolean);

    for (const configPath of configPaths) {
      try {
        const { stdout: configContent } = await ssh.execCommand(
          `cat ${shq(configPath)}`
        );

        const dbName = configContent.match(/DB_NAME['"]\s*,\s*['"]([^'"]+)/)?.[1] ?? "";
        const dbUser = configContent.match(/DB_USER['"]\s*,\s*['"]([^'"]+)/)?.[1] ?? "";
        const dbPassword = configContent.match(/DB_PASSWORD['"]\s*,\s*['"]([^'"]+)/)?.[1] ?? "";
        const dbHost = configContent.match(/DB_HOST['"]\s*,\s*['"]([^'"]+)/)?.[1] ?? "localhost";

        // Domain tespiti: tüm Plesk yapılarını destekle
        //
        // Yapı 1 — Ana domain (httpdocs altında):
        //   /var/www/vhosts/example.com/httpdocs/wp-config.php
        //
        // Yapı 2 — Subdomain (Plesk "subdomains/" klasörü):
        //   /var/www/vhosts/example.com/subdomains/blog/httpdocs/wp-config.php
        //
        // Yapı 3 — Subdomain (doğrudan klasör, subdomains/ yok):
        //   /var/www/vhosts/example.com/blog/wp-config.php
        //   /var/www/vhosts/example.com/blog/httpdocs/wp-config.php
        //
        // Yapı 4 — Subdomain ayrı vhost olarak:
        //   /var/www/vhosts/blog.example.com/httpdocs/wp-config.php

        // Plesk sistem klasörleri — bunlar subdomain adı olamaz
        const PLESK_SYSTEM_DIRS = new Set([
          "httpdocs", "httpsdocs", "cgi-bin", "logs", "private", "tmp",
          "anon_ftp", "error_docs", "web_users", "bin", "etc", "statistics",
          "public_html", "public_ftp", "wp-includes", "wp-admin",
        ]);

        const pathParts = configPath.split("/");
        const vhostIndex = pathParts.indexOf("vhosts");
        const subdomainsIndex = pathParts.indexOf("subdomains");

        let domain = "";
        if (vhostIndex !== -1) {
          const mainDomain = pathParts[vhostIndex + 1] ?? "";

          if (subdomainsIndex !== -1 && subdomainsIndex > vhostIndex) {
            // Yapı 2: .../subdomains/{sub}/...
            const subName = pathParts[subdomainsIndex + 1] ?? "";
            domain = subName ? `${subName}.${mainDomain}` : mainDomain;

          } else {
            // Yapı 1, 3 veya 4
            const dirAfterDomain = pathParts[vhostIndex + 2] ?? "";

            if (!dirAfterDomain || dirAfterDomain === "wp-config.php") {
              // Doğrudan vhost kökünde
              domain = mainDomain;
            } else if (PLESK_SYSTEM_DIRS.has(dirAfterDomain)) {
              // Yapı 1: .../httpdocs/wp-config.php → ana domain
              domain = mainDomain;
            } else if (dirAfterDomain.includes(".") && dirAfterDomain.endsWith(mainDomain)) {
              // Yapı 4b: dizin adı tam FQDN → doğrudan kullan
              domain = dirAfterDomain;
            } else {
              // Yapı 3: .../klinik/wp-config.php veya .../klinik/httpdocs/wp-config.php
              // Dizin adı muhtemelen subdomain prefix
              domain = `${dirAfterDomain}.${mainDomain}`;
            }
          }
        }

        const wpPath = configPath.replace("/wp-config.php", "");

        if (domain && dbName) {
          sites.push({ domain, path: wpPath, dbName, dbUser, dbPassword, dbHost });
        }
      } catch {
        // Bu siteyi atla
      }
    }
  } finally {
    ssh.dispose();
  }

  return sites;
}

export async function exportSiteFiles(
  conn: PleskConnection,
  sitePath: string,
  localOutputPath: string,
  onLog?: (message: string) => Promise<void> | void
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const ssh = await connectSsh(conn);
  const remoteTempPath = `/tmp/coolwp_files_${Date.now()}.tar.gz`;
  try {
    await safeLog(`Dosya arşivi oluşturuluyor: ${sitePath}/wp-content → ${remoteTempPath}`);
    // wp-config.php HER ZAMAN hariç tutulur — Coolify kendi wp-config.php'sini üretir,
    // Plesk'teki wp-config.php eski DB bilgilerini içerir ve ezerse WP bağlanamaz.
    // NOT: GNU tar'da --exclude seçenekleri dosya argümanlarından ÖNCE gelmeli —
    // sonra yazıldığında (pozisyonel) etkisiz kalıyor ve wp-config.php arşive giriyordu.
    const tarRes = await ssh.execCommand(
      `tar -czf '${remoteTempPath}' --exclude='./wp-config.php' -C ${shq(sitePath)} ./wp-content 2>/dev/null || ` +
      `tar -czf '${remoteTempPath}' --exclude='*.log' --exclude='./wp-config.php' --exclude='./.htaccess' -C ${shq(sitePath)} . 2>/dev/null`
    );
    if (tarRes.stderr && tarRes.code !== 0) {
      await safeLog(`tar çıkış kodu: ${tarRes.code} — ${tarRes.stderr.slice(0, 200)}`);
    }
    const { stdout: sizeOut } = await ssh.execCommand(
      `stat -c%s '${remoteTempPath}' 2>/dev/null || wc -c < '${remoteTempPath}'`
    );
    const sizeBytes = parseInt(sizeOut.trim()) || 0;
    await safeLog(`Arşiv hazır: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB — sunucudan indiriliyor`);
    // Remote'tan local'a indir
    await ssh.getFile(localOutputPath, remoteTempPath);
    await safeLog(`Dosya arşivi indirildi: ${localOutputPath}`);
  } finally {
    await ssh.execCommand(`rm -f '${remoteTempPath}'`).catch(() => {});
    ssh.dispose();
  }
}

export async function exportDatabase(
  conn: PleskConnection,
  dbName: string,
  dbUser: string,
  dbPassword: string,
  localOutputPath: string,
  onLog?: (message: string) => Promise<void> | void
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const ssh = await connectSsh(conn);
  const remoteTempPath = `/tmp/coolwp_db_${Date.now()}.sql`;
  try {
    await safeLog(`Veritabanı dump alınıyor: ${dbName} (kullanıcı: ${dbUser}) → ${remoteTempPath}`);
    const safeUser = sanitizeDbId(dbUser, "DB kullanıcı adı");
    const safeName = sanitizeDbId(dbName, "DB adı");
    const escapedPass = dbPassword.replace(/'/g, "'\\''");
    // mariadb-dump varsa onu dene, yoksa mysqldump kullan
    const { code, stderr } = await ssh.execCommand(
      `command -v mariadb-dump >/dev/null 2>&1 && ` +
      `mariadb-dump -u '${safeUser}' -p'${escapedPass}' '${safeName}' > '${remoteTempPath}' || ` +
      `mysqldump -u '${safeUser}' -p'${escapedPass}' '${safeName}' > '${remoteTempPath}'`
    );
    if (code !== 0 && code !== null) {
      throw new Error(`mysqldump hatası (exit ${code}): ${stderr}`);
    }
    const { stdout: sizeOut } = await ssh.execCommand(
      `stat -c%s '${remoteTempPath}' 2>/dev/null || wc -c < '${remoteTempPath}'`
    );
    const sizeBytes = parseInt(sizeOut.trim()) || 0;
    await safeLog(`SQL dump hazır: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB — sunucudan indiriliyor`);
    // Remote'tan local'a indir
    await ssh.getFile(localOutputPath, remoteTempPath);
    await safeLog(`SQL dump indirildi: ${localOutputPath}`);
  } finally {
    await ssh.execCommand(`rm -f '${remoteTempPath}'`).catch(() => {});
    ssh.dispose();
  }
}

// --- Coolify sunucusu SSH yardımcıları ---

export async function connectCoolifyServerSSH(
  host: string,
  port = 22,
  user = "root"
): Promise<NodeSSH> {
  const cfg = await getConfig();
  const sshHost = cfg.sshHost || host;
  const sshPort = cfg.sshPort ? Number(cfg.sshPort) : port;
  const sshUser = cfg.sshUser || user;
  const sshPassword = cfg.sshPassword;
  const keyEnv = cfg.sshPrivateKey;

  const ssh = new NodeSSH();

  if (sshPassword) {
    // Şifre ile bağlan (en basit yol)
    await ssh.connect({ host: sshHost, port: sshPort, username: sshUser, password: sshPassword, readyTimeout: 20000 });
  } else if (keyEnv) {
    // Private key ile bağlan
    const normalized = keyEnv.trim().replace(/^['\"]|['\"]$/g, "");
    const privateKey = resolvePrivateKey(normalized);
    await ssh.connect({ host: sshHost, port: sshPort, username: sshUser, privateKey, readyTimeout: 20000 });
  } else {
    throw new Error("COOLIFY_SERVER_SSH_PASSWORD veya COOLIFY_SSH_PRIVATE_KEY env var'larından biri gerekli");
  }

  return ssh;
}

// OPENSSH / RSA / EC / PKCS#8 ("BEGIN PRIVATE KEY") formatlarının hepsini kabul et
const PRIVATE_KEY_RE = /-----BEGIN (OPENSSH |RSA |EC |DSA |ENCRYPTED )?PRIVATE KEY-----/;

function resolvePrivateKey(value: string): string {
  // 1) Raw key (multiline or escaped-newline) support.
  const rawCandidate = value.replace(/\\n/g, "\n").trim();
  if (PRIVATE_KEY_RE.test(rawCandidate)) {
    return rawCandidate;
  }

  // 2) Base64-encoded key support (standard and URL-safe base64).
  const sanitized = value.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = sanitized + "=".repeat((4 - (sanitized.length % 4)) % 4);

  try {
    const decoded = Buffer.from(padded, "base64").toString("utf8").replace(/\\n/g, "\n").trim();
    if (PRIVATE_KEY_RE.test(decoded)) {
      return decoded;
    }
  } catch {
    // no-op: we throw a clear error below
  }

  throw new Error(
    "COOLIFY_SSH_PRIVATE_KEY formatı geçersiz. Raw private key veya base64-encoded private key bekleniyor"
  );
}

export async function findContainer(
  ssh: NodeSSH,
  serviceUuid: string,
  serviceName: string
): Promise<string> {
  const shortUuid = serviceUuid.replace(/-/g, "").slice(0, 12);

  // 1) Compose service label ile bul
  const { stdout } = await ssh.execCommand(
    `docker ps --filter "label=com.docker.compose.service=${serviceName}" --format '{{.Names}}' | grep -i '${shortUuid}' | head -1`
  );
  if (stdout.trim()) return stdout.trim();

  // 2) İsim eşleşmesiyle bul (UUID + servis adı) — DB arıyorsa image'a göre de filtrele
  const { stdout: allByUuid } = await ssh.execCommand(
    `docker ps --format '{{.Names}}\\t{{.Image}}' | grep -i '${shortUuid}'`
  );
  const allLines = allByUuid.trim().split("\n").filter(Boolean);

  if (serviceName === "mysql" || serviceName === "mariadb" || serviceName === "db") {
    // Önce image adına göre DB container'ını bul
    const dbLine = allLines.find((l) => {
      const img = l.split("\t")[1]?.toLowerCase() ?? "";
      return img.includes("mysql") || img.includes("mariadb") || img.includes("percona");
    });
    if (dbLine) return dbLine.split("\t")[0].trim();

    // Sonra servis adına göre bul
    const nameMatch = allLines.find((l) => l.split("\t")[0].toLowerCase().includes(serviceName));
    if (nameMatch) return nameMatch.split("\t")[0].trim();
  } else {
    // Diğer servisler için: UUID + servis adı eşleşmesi
    const nameMatch = allLines.find((l) => l.split("\t")[0].toLowerCase().includes(serviceName));
    if (nameMatch) return nameMatch.split("\t")[0].trim();
  }

  throw new Error(`${serviceName} container bulunamadı (service: ${serviceUuid})`);
}

// --- Shared MySQL helpers ---

export function siteDbName(domain: string): string {
  return "wp_" + domain.replace(/[^a-z0-9]/gi, "_").toLowerCase().slice(0, 60);
}

// NOT: Eski senkron `sharedMysqlContainer()` (sadece env okuyan, DB config'i ve
// redeploy sonrası değişen container adını yok sayan) helper kaldırıldı — hiçbir
// yerde kullanılmıyordu; tek doğru yol `resolveSharedMysqlContainer(ssh, serviceUuid)`.
async function sharedMysqlContainerAsync(): Promise<string> {
  const cfg = await getConfig();
  const c = cfg.mysqlContainer || process.env.SHARED_MYSQL_CONTAINER;
  if (!c) throw new Error("SHARED_MYSQL_CONTAINER ayarlanmamış. Ayarlar sayfasından yapılandırın.");
  return c;
}

/**
 * Shared MySQL container'ını GÜVENLİ şekilde çözer:
 *   1. Config'den (DB önce, env fallback) kayıtlı adı okur
 *   2. `docker inspect` ile hâlâ RUNNING olduğunu doğrular
 *   3. Değilse (Coolify redeploy'da container adı DEĞİŞMİŞ olabilir — yeni suffix)
 *      `findContainer(serviceUuid, "mysql")` ile canlı olarak yeniden bulur
 *   4. Yeni adı config'e kalıcı olarak kaydeder
 *
 * Kritik: `docker exec {container} ...` KOMUTU container adını (name) bekliyor.
 * Compose servis adı ("mysql") HOST üzerinden `docker exec` için DEĞİL, sadece
 * container-içi ağ DNS'inde çalışır. Bu yüzden `SHARED_MYSQL_CONTAINER` env
 * değeri yanlışlıkla "mysql" gibi servis adına ayarlanmışsa, canlı container
 * adına düşülüyor.
 */
export async function resolveSharedMysqlContainer(
  ssh: NodeSSH,
  serviceUuid?: string
): Promise<string> {
  const container = await sharedMysqlContainerAsync().catch(() => "");

  // Kayıtlı ad RUNNING mı? (Geçersiz karakter içeren ad shell'e hiç verilmez)
  if (container && CONTAINER_NAME_RE.test(container)) {
    const check = await ssh.execCommand(`docker inspect -f '{{.State.Running}}' ${container} 2>/dev/null`);
    if (check.code === 0 && check.stdout.trim() === "true") return container;
  }

  // Değilse — serviceUuid varsa canlı olarak yeniden bul
  if (serviceUuid) {
    const fresh = await findContainer(ssh, serviceUuid, "mysql");
    if (fresh) {
      if (fresh !== container) {
        await saveConfig({ mysqlContainer: fresh }).catch(() => {});
      }
      return fresh;
    }
  }

  throw new Error(
    `Shared MySQL container bulunamadı${container ? ` (kayıtlı: "${container}")` : ""}. ` +
    `Coolify stack RUNNING durumda mı? SHARED_MYSQL_CONTAINER env veya kayıtlı ad geçersiz olabilir.`
  );
}

/**
 * Returns the first Docker network name the shared MySQL container belongs to
 * (excluding the built-in 'bridge' network).
 */
export async function getSharedMysqlNetwork(coolifyServerIp: string, serviceUuid?: string): Promise<string> {
  const ssh = await connectCoolifyServerSSH(coolifyServerIp);
  try {
    const container = await resolveSharedMysqlContainer(ssh, serviceUuid);
    const { stdout } = await ssh.execCommand(
      `docker inspect ${container} --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}'`
    );
    const networks = stdout.trim().split(/\s+/).filter(Boolean).filter((n) => n !== "bridge");
    if (!networks.length) throw new Error(`Shared MySQL container'ın Docker ağı bulunamadı: ${container}`);
    return networks[0];
  } finally {
    ssh.dispose();
  }
}

/**
 * Creates a database in the shared MySQL container and grants the WP user full access.
 * `serviceUuid` verilirse (Paylaşımlı Hosting stack'i), kayıtlı container adı
 * artık RUNNING değilse (redeploy sonrası yeni suffix ile yeniden oluşmuş
 * olabilir) canlı olarak yeniden bulunur ve kayıt güncellenir.
 */
export async function setupSharedMysqlDatabase(
  coolifyServerIp: string,
  dbName: string,
  onLog?: (message: string) => Promise<void> | void,
  serviceUuid?: string
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const cfg = await getConfig();
  const rootPass = (cfg.mysqlRootPassword || process.env.SHARED_MYSQL_ROOT_PASSWORD) ?? "";
  const wpUser = (cfg.mysqlUser || process.env.SHARED_MYSQL_USER) ?? "mariadwp";

  const ssh = await connectCoolifyServerSSH(coolifyServerIp);
  try {
    const container = await resolveSharedMysqlContainer(ssh, serviceUuid);

    await safeLog(`Shared MySQL'de veritabanı oluşturuluyor: ${dbName} (container: ${container})`);
    const wpPass = (cfg.mysqlPassword || process.env.SHARED_MYSQL_PASSWORD) ?? "";
    // Shell/SQL injection koruması: DB adı yalnızca [a-zA-Z0-9_-], kullanıcı sanitize,
    // parolalar önce SQL (tek tırnak) sonra shell çift-tırnak bağlamı için escape edilir.
    if (!/^[a-zA-Z0-9_-]+$/.test(dbName)) throw new Error(`Geçersiz DB adı: "${dbName}"`);
    const safeWpUser = sanitizeDbId(wpUser, "DB kullanıcı adı");
    const sqlWpPass = wpPass.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/[\\"$`]/g, "\\$&");
    const escapedRootPass = rootPass.replace(/'/g, "'\\''");
    const sql = [
      `CREATE DATABASE IF NOT EXISTS \\\`${dbName}\\\`;`,
      `CREATE USER IF NOT EXISTS '${safeWpUser}'@'%' IDENTIFIED BY '${sqlWpPass}';`,
      `GRANT ALL PRIVILEGES ON \\\`${dbName}\\\`.* TO '${safeWpUser}'@'%';`,
      `FLUSH PRIVILEGES;`,
    ].join(" ");
    const { code, stderr } = await ssh.execCommand(
      `docker exec ${container} ${await resolveMysqlClient(ssh, container)} -uroot -p'${escapedRootPass}' -e "${sql}"`
    );
    if (code !== 0) throw new Error(`DB oluşturma hatası (exit ${code}): ${stderr}`);
    await safeLog(`Veritabanı hazır: ${dbName}`);
  } finally {
    ssh.dispose();
  }
}

// ─── Shell Injection Koruma ────────────────────────────────────────────────────
/**
 * MySQL/MariaDB kimlik bilgilerinde ve DB adlarında sadece izin verilen
 * karakterleri geçirir. Beklenmedik karakterler shell injection'a yol açar.
 * DB adları: [a-zA-Z0-9_-]
 * Kullanıcı adları: [a-zA-Z0-9_@.-]
 */
export function sanitizeDbId(val: string, label = "değer"): string {
  const safe = val.replace(/[^a-zA-Z0-9_\-\.@]/g, "");
  if (!safe) throw new Error(`Geçersiz veya boş ${label}: "${val}"`);
  return safe;
}

/** Tablo prefix'ini sanitize eder: sadece [a-zA-Z0-9_] */
function sanitizeTablePrefix(prefix: string): string {
  const safe = prefix.replace(/[^a-zA-Z0-9_]/g, "");
  return safe || "wp_";
}

async function getMysqlCredentials(ssh: NodeSSH, container: string) {
  const { stdout } = await ssh.execCommand(
    `docker inspect ${container} --format '{{range .Config.Env}}{{println .}}{{end}}'`
  );
  // MariaDB 10.6+ MARIADB_* prefix kullanıyor; MySQL ise MYSQL_* kullanıyor
  const dbUser =
    stdout.match(/MYSQL_USER=([^\n]+)/)?.[1]?.trim() ??
    stdout.match(/MARIADB_USER=([^\n]+)/)?.[1]?.trim() ??
    "root";
  const dbPass =
    stdout.match(/MYSQL_PASSWORD=([^\n]+)/)?.[1]?.trim() ??
    stdout.match(/MARIADB_PASSWORD=([^\n]+)/)?.[1]?.trim() ??
    "";
  const rootPass =
    stdout.match(/MYSQL_ROOT_PASSWORD=([^\n]+)/)?.[1]?.trim() ??
    stdout.match(/MARIADB_ROOT_PASSWORD=([^\n]+)/)?.[1]?.trim() ??
    "";
  const dbName =
    stdout.match(/MYSQL_DATABASE=([^\n]+)/)?.[1]?.trim() ??
    stdout.match(/MARIADB_DATABASE=([^\n]+)/)?.[1]?.trim() ??
    "wordpress";
  return { dbUser, dbPass: dbUser !== "root" ? dbPass : rootPass, dbName };
}

/**
 * WordPress container'ının WORDPRESS_DB_NAME env var'ından gerçek DB adını okur.
 * Yedek ve URL güncelleme işlemlerinde MySQL MYSQL_DATABASE env'ine değil
 * bu değere güvenmek gerekir; çünkü Plesk dump'ı import edildiğinde farklı bir
 * DB adı oluşabilir ve WordPress bu adı WORDPRESS_DB_NAME ile bilir.
 */
async function getWpContainerDbName(ssh: NodeSSH, serviceUuid: string): Promise<string | null> {
  try {
    const wpContainer = await findContainer(ssh, serviceUuid, "wordpress");
    const { stdout } = await ssh.execCommand(
      `docker inspect ${wpContainer} --format '{{range .Config.Env}}{{println .}}{{end}}'`
    );
    return stdout.match(/WORDPRESS_DB_NAME=([^\n]+)/)?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

/**
 * Bazı MySQL container'ları (resmi `mysql:8` image'i) sadece `mysql` CLI
 * client'ı içerir, `mariadb` binary'si yoktur (MariaDB image'lerinde ise
 * tersi de olabilir). Hangi client'ın mevcut olduğunu tespit edip onu kullanır
 * — aksi halde "exec: mariadb: executable file not found" (exit 126) hatası alınır.
 */
async function resolveMysqlClient(ssh: NodeSSH, container: string): Promise<string> {
  const { stdout } = await ssh.execCommand(
    `docker exec ${container} sh -c 'command -v mariadb >/dev/null 2>&1 && echo mariadb || echo mysql'`
  );
  return stdout.trim() === "mariadb" ? "mariadb" : "mysql";
}

async function waitForMySQL(
  ssh: NodeSSH,
  container: string,
  creds: { dbUser: string; dbPass: string; dbName: string },
  maxAttempts = 24
): Promise<void> {
  const safeUser = creds.dbUser.replace(/'/g, "'\\''");
  const safePass = creds.dbPass.replace(/'/g, "'\\''");
  for (let i = 0; i < maxAttempts; i++) {
    const client = await resolveMysqlClient(ssh, container).catch(() => "mysql");
    const { code } = await ssh.execCommand(
      `timeout 10s docker exec ${container} ${client} -u'${safeUser}' -p'${safePass}' -e 'SELECT 1' 2>/dev/null`
    );
    if (code === 0) return;
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error("MySQL hazır olmadı (2 dakika beklendi)");
}

export async function importDatabaseToContainer(
  coolifyServerIp: string,
  serviceUuid: string,
  localSqlPath: string,
  onLog?: (message: string) => Promise<void> | void,
  sharedDbName?: string
): Promise<void> {
  const safeLog = async (message: string) => {
    try {
      await onLog?.(message);
    } catch {
      // logging failures should not break migration flow
    }
  };

  // Shared MySQL modu: config'de mysqlContainer var VEYA env'de tanımlı VEYA sharedDbName ile
  // çağrılmışsa (Paylaşımlı Hosting Container akışı) shared modda kabul et.
  // NOT: `useShared` sadece env'e bakmıyor artık — kullanıcının docker-compose.allinone
  // deploy'unda SHARED_MYSQL_CONTAINER env olarak set edilmemiş olabilir, kayıtlı ad
  // DB'de config_mysqlContainer olarak duruyor.
  const cfgForShared = await getConfig();
  const useShared = !!sharedDbName && (!!cfgForShared.mysqlContainer || !!process.env.SHARED_MYSQL_CONTAINER);

  await safeLog(`DB import için Coolify SSH bağlantısı açılıyor (${coolifyServerIp})`);
  const ssh = await connectCoolifyServerSSH(coolifyServerIp);
  const remoteTempPath = `/tmp/coolwp_import_${Date.now()}.sql`;
  try {
    await safeLog(`SQL dosyası sunucuya yükleniyor: ${remoteTempPath}`);
    await ssh.putFile(localSqlPath, remoteTempPath);

    let mysqlContainer: string;
    let creds: { dbUser: string; dbPass: string; dbName: string };

    if (useShared && sharedDbName) {
      // resolveSharedMysqlContainer: kayıtlı ad RUNNING değilse (redeploy sonrası
      // container adı DEĞİŞMİŞ olabilir) findContainer ile canlı olarak yeniden bulur
      // ve config'i günceller. `docker exec {container} ...` mutlaka container adı
      // (compose servis adı DEĞİL) beklediği için bu adım kritik.
      mysqlContainer = await resolveSharedMysqlContainer(ssh, serviceUuid);
      const wpUser = (cfgForShared.mysqlUser || process.env.SHARED_MYSQL_USER) ?? "mariadwp";
      const wpPass = (cfgForShared.mysqlPassword || process.env.SHARED_MYSQL_PASSWORD) ?? "";
      creds = { dbUser: wpUser, dbPass: wpPass, dbName: sharedDbName };
      await safeLog(`Shared MySQL container kullanılıyor: ${mysqlContainer}, DB: ${sharedDbName}`);
      // Shared container zaten çalışıyor, waitForMySQL atlanıyor
    } else {
      await safeLog("MySQL/MariaDB container aranıyor");
      // "mysql" veya "mariadb" servis adıyla dene
      let mysqlContainerTemp = "";
      for (const candidate of ["mysql", "mariadb", "db"]) {
        try {
          mysqlContainerTemp = await findContainer(ssh, serviceUuid, candidate);
          break;
        } catch { continue; }
      }
      if (!mysqlContainerTemp) {
        throw new Error(`MySQL/MariaDB container bulunamadı (serviceUuid: ${serviceUuid})`);
      }
      mysqlContainer = mysqlContainerTemp;
      await safeLog(`MySQL container bulundu: ${mysqlContainer}`);

      await safeLog("MySQL kimlik bilgileri okunuyor");
      creds = await getMysqlCredentials(ssh, mysqlContainer);

      await safeLog("MySQL hazır olma kontrolü başladı");
      await waitForMySQL(ssh, mysqlContainer, creds);
    }

    await safeLog("MySQL hazır, import başlatılıyor");

    // Plesk dump'ı "CREATE DATABASE `wp_xxx`; USE `wp_xxx`;" içerebilir.
    // Bu satırlar hedef DB adını override eder → veriler yanlış DB'ye gider.
    // sed ile bu satırları kaldırıp dump'ı her zaman creds.dbName DB'sine yaz.
    const safeDbUser = sanitizeDbId(creds.dbUser, "DB kullanıcı adı");
    const safeDbName = sanitizeDbId(creds.dbName, "DB adı");
    const escapedDbPass = creds.dbPass.replace(/'/g, "'\\''");

    // ÖNEMLI: Eski kod sh -c "..." içinde \"$c\" ve \"$CLIENT_PASS\" kullanıyordu.
    // JavaScript template literal'da \" → " (unescaped quote) olur; bu dış double-quote
    // string'ini kırarak "Unterminated quoted string" hatasına yol açıyordu.
    //
    // Düzeltme: dış sh -c "..." sarmalayıcısı kaldırıldı.
    // Pipeline remote shell tarafından doğrudan çalıştırılır.
    // sh -c '...' tek-quote ile güvenli — $VAR container env'inden expand edilir.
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
      const details = (stderr || stdout || "bilinmeyen hata").trim();
      throw new Error(`DB import hatası (exit ${code}): ${details}`);
    }
    if (stderr && !stderr.toLowerCase().includes("warning")) {
      throw new Error(`DB import hatası: ${stderr.trim()}`);
    }
    await safeLog("DB import komutu başarıyla tamamlandı");
  } finally {
    await ssh.execCommand(`rm -f '${remoteTempPath}'`).catch(() => {});
    ssh.dispose();
  }
}

export async function updateWordPressUrls(
  coolifyServerIp: string,
  serviceUuid: string,
  oldDomain: string,
  newDomain: string,
  sharedDbName?: string,
  tablePrefix = "wp_",
  onLog?: (message: string) => Promise<void> | void
): Promise<void> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const cfgForShared2 = await getConfig();
  const useShared = !!sharedDbName && (!!cfgForShared2.mysqlContainer || !!process.env.SHARED_MYSQL_CONTAINER);
  const ssh = await connectCoolifyServerSSH(coolifyServerIp);
  const optionsTable = `${tablePrefix}options`;
  try {
    let mysqlContainer: string;
    let creds: { dbUser: string; dbPass: string; dbName: string };

    if (useShared && sharedDbName) {
      mysqlContainer = await resolveSharedMysqlContainer(ssh, serviceUuid);
      const wpUser = (cfgForShared2.mysqlUser || process.env.SHARED_MYSQL_USER) ?? "mariadwp";
      const wpPass = (cfgForShared2.mysqlPassword || process.env.SHARED_MYSQL_PASSWORD) ?? "";
      creds = { dbUser: wpUser, dbPass: wpPass, dbName: sharedDbName };
      await safeLog(`URL güncelleme: shared MySQL (${mysqlContainer}), DB: ${sharedDbName}, tablo: ${optionsTable}`);
    } else {
      // Standalone: "mysql" veya "mariadb" servis adıyla dene
      let mysqlContainerTemp = "";
      for (const candidate of ["mysql", "mariadb", "db"]) {
        try {
          mysqlContainerTemp = await findContainer(ssh, serviceUuid, candidate);
          break;
        } catch { continue; }
      }
      if (!mysqlContainerTemp) throw new Error(`MySQL/MariaDB container bulunamadı (serviceUuid: ${serviceUuid})`);
      mysqlContainer = mysqlContainerTemp;
      creds = await getMysqlCredentials(ssh, mysqlContainer);
      // WordPress container'ının gerçekte kullandığı DB adını al (import sonrası farklı olabilir)
      const wpDbName = await getWpContainerDbName(ssh, serviceUuid);
      if (wpDbName && wpDbName !== creds.dbName) {
        creds = { ...creds, dbName: wpDbName };
      }
      await safeLog(`URL güncelleme: MySQL container (${mysqlContainer}), DB: ${creds.dbName}, tablo: ${optionsTable}`);
    }

    if (oldDomain === newDomain) {
      await safeLog(`Domain değişmedi ('${oldDomain}'), URL güncelleme adımı atlanıyor.`);
      return;
    }
    // SQL injection koruması: domain değerleri tek-tırnak escape, ardından
    // (komut shell çift-tırnak içinde) shell özel karakterleri escape
    const shDq = (s: string) => s.replace(/[\\"$`]/g, "\\$&");
    const safeOld = shDq(oldDomain.replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
    const safeNew = shDq(newDomain.replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
    const safeTable = sanitizeTablePrefix(tablePrefix) + "options";
    const safeUser = sanitizeDbId(creds.dbUser, "DB kullanıcı");
    const safeName = sanitizeDbId(creds.dbName, "DB adı");
    const escapedPass = creds.dbPass.replace(/'/g, "'\\''");
    await safeLog(`siteurl/home güncelleniyor: '${safeOld}' → '${safeNew}'`);
    const client = await resolveMysqlClient(ssh, mysqlContainer).catch(() => "mysql");
    const { code, stderr, stdout } = await ssh.execCommand(
      `docker exec ${mysqlContainer} ${client} -u'${safeUser}' -p'${escapedPass}' '${safeName}' -e ` +
      // Backtick shell çift-tırnak içinde komut ikamesi (command substitution) olur —
      // tablo adı boşalıp SQL sözdizimi hatasına yol açıyordu; `\`` olarak escape ediliyor.
      `"UPDATE \\\`${safeTable}\\\` SET option_value=REPLACE(option_value,'${safeOld}','${safeNew}') WHERE option_name IN ('siteurl','home');"` 
    );
    if (code !== 0 && code !== null) {
      throw new Error(`URL güncelleme hatası (exit ${code}): ${stderr || stdout}`);
    }
    await safeLog(`URL güncelleme sorgusu tamamlandı (exit: ${code ?? 0})`);
  } finally {
    ssh.dispose();
  }
}

/**
 * WordPress wp-config.php dosyasını Plesk SSH üzerinden okuyarak
 * $table_prefix değerini döndürür. Bulamazsa "wp_" döner.
 */
export async function detectTablePrefix(
  conn: PleskConnection,
  sitePath: string,
  onLog?: (message: string) => Promise<void> | void
): Promise<string> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  try {
    const ssh = await connectSsh(conn);
    try {
      const configPath = sitePath.replace(/\/?$/, "/") + "wp-config.php";
      await safeLog(`wp-config.php okunuyor: ${configPath}`);
      const { stdout } = await ssh.execCommand(`cat ${shq(configPath)} 2>/dev/null`);
      if (!stdout.trim()) {
        await safeLog(`wp-config.php bulunamadı veya boş, varsayılan prefix kullanılıyor: wp_`);
        return "wp_";
      }
      await safeLog(`wp-config.php okundu (${stdout.length} karakter)`);
      const match = stdout.match(/\$table_prefix\s*=\s*['"]([^'"]+)['"]/);
      const rawPrefix = match?.[1] ?? "wp_";
      // Shell injection koruması: prefix'te sadece [a-zA-Z0-9_] olmalı
      const prefix = sanitizeTablePrefix(rawPrefix) || "wp_";
      if (match) {
        await safeLog(`$table_prefix bulundu: '${prefix}'`);
      } else {
        await safeLog(`$table_prefix satırı bulunamadı, varsayılan kullanılıyor: wp_`);
      }
      return prefix;
    } finally {
      ssh.dispose();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await safeLog(`detectTablePrefix hata (varsayılan wp_ kullanılıyor): ${msg}`).catch(() => {});
    return "wp_";
  }
}

export async function testConnection(conn: PleskConnection): Promise<boolean> {
  try {
    const ssh = await connectSsh(conn);
    try {
      const res = await ssh.execCommand("echo ok");
      return res.stdout.trim() === "ok";
    } finally {
      ssh.dispose();
    }
  } catch {
    return false;
  }
}

/**
 * `ssh.execCommand` doğası itibariyle timeout desteklemiyor — uzak komut
 * (ör. mysqldump, tar) askıda kalırsa (network sorunu, kilitli tablo vb.)
 * çağıran taraf da SONSUZA KADAR bekler. Bu, kullanıcının bildirdiği "yedek
 * 1 saat geçti ama bitmedi, hata da yok" donmasının olası kaynaklarından biri
 * (Faz 21). Bu sarmalayıcı, süre dolduğunda net bir hata ile reddeder.
 */
export async function execWithTimeout(
  ssh: NodeSSH,
  command: string,
  timeoutMs: number,
  label = "SSH komutu"
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} zaman aşımına uğradı (${Math.round(timeoutMs / 60000)} dk)`)),
      timeoutMs
    );
    ssh.execCommand(command).then(
      (res) => { clearTimeout(timer); resolve(res); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

/**
 * `ssh.getFile()`/`ssh.putFile()` (SFTP) de `execCommand` gibi hiçbir zaman
 * aşımı desteklemiyordu (Faz 21'de sadece uzak komutlara — mysqldump/tar —
 * eklenmişti, SFTP transfer adımı GÖZDEN KAÇMIŞTI). Büyük dosyalarda (yüzlerce
 * MB - birkaç GB) bu adım birkaç dakika sürebilir ve bu SÜRE BOYUNCA hiçbir
 * log satırı görünmediği için kullanıcıya "donmuş" gibi görünüyordu — bu
 * yüzden burada hem bir güvenlik timeout'u HEM de `step` callback'i ile
 * gerçek zamanlı ilerleme (% olarak) sağlanıyor (Faz 26).
 */
export async function sftpGetWithTimeout(
  ssh: NodeSSH,
  localFile: string,
  remoteFile: string,
  timeoutMs: number,
  label = "SFTP indirme",
  onProgress?: (pct: number) => void
): Promise<void> {
  let lastLoggedPct = -1;
  const transferOptions = {
    step: (transferred: number, _chunk: number, total: number) => {
      if (!total || !onProgress) return;
      const pct = Math.floor((transferred / total) * 100);
      if (pct >= lastLoggedPct + 20 || pct === 100) {
        lastLoggedPct = pct;
        onProgress(pct);
      }
    },
  };
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} zaman aşımına uğradı (${Math.round(timeoutMs / 60000)} dk)`)),
      timeoutMs
    );
    ssh.getFile(localFile, remoteFile, null, transferOptions).then(
      () => { clearTimeout(timer); resolve(); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

/** `sftpGetWithTimeout` ile aynı, yükleme (putFile) yönü için — bkz. yukarısı. */
export async function sftpPutWithTimeout(
  ssh: NodeSSH,
  localFile: string,
  remoteFile: string,
  timeoutMs: number,
  label = "SFTP yükleme",
  onProgress?: (pct: number) => void
): Promise<void> {
  let lastLoggedPct = -1;
  const transferOptions = {
    step: (transferred: number, _chunk: number, total: number) => {
      if (!total || !onProgress) return;
      const pct = Math.floor((transferred / total) * 100);
      if (pct >= lastLoggedPct + 20 || pct === 100) {
        lastLoggedPct = pct;
        onProgress(pct);
      }
    },
  };
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} zaman aşımına uğradı (${Math.round(timeoutMs / 60000)} dk)`)),
      timeoutMs
    );
    ssh.putFile(localFile, remoteFile, null, transferOptions).then(
      () => { clearTimeout(timer); resolve(); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

// NOT: exportDatabaseFromContainer / exportFilesFromContainer (eski
// "hostingMode: coolify" per-site container mimarisi için yazılmışlardı)
// Faz 20 kod temizliğinde kaldırıldı — artık tüm siteler "shared" modunda,
// bkz. shared-hosting.ts → exportSharedSiteDatabase / exportSharedSiteFiles.
