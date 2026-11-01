/**
 * Güvenlik Modülü — ClamAV Dosya Taraması + DB Zararlı-Kod Taraması (Faz 35)
 *
 * Mimari, mevcut backup-engine.ts / shared-hosting.ts pattern'iyle birebir
 * uyumlu: tek OpenLiteSpeed container'ı (Paylaşımlı Hosting Container),
 * SSH + `docker exec` üzerinden komut çalıştırma, DB'ye canlı log yazma,
 * genel bir "watchdog" zaman aşımı.
 *
 * Dosya taraması:
 *   - ClamAV, resmi OpenLiteSpeed image'inde HAZIR GELMİYOR — ilk taramadan
 *     önce container içine (`docker exec -u 0`) kurulur (apt-get + freshclam).
 *     Container her Coolify redeploy'unda yeniden oluşturulduğu için bu kurulum
 *     kalıcı DEĞİL, gerekirse her seferinde tekrarlanır (idempotent kontrol).
 *   - `clamscan -r --move=<quarantine>` ile docroot taranır — bulunan zararlı
 *     dosya OTOMATİK olarak `/var/www/vhosts/_quarantine`'a taşınır (bu, aynı
 *     zamanda dosyayı canlı siteden anında kaldırır — kullanıcının istediği
 *     "otomatik karantina + silme" tam olarak budur).
 *
 * DB taraması:
 *   - ClamAV canlı bir MySQL veritabanının satırlarını tarayamaz. Bunun için
 *     `wp eval` (WP-CLI) üzerinden doğrudan $wpdb kullanılıyor — ekstra bir
 *     mysql CLI client bağımlılığı YOK, WordPress'in kendi DB bağlantısı
 *     (mysqli, PHP'nin gerekli bir parçası) kullanılıyor.
 *   - Bulunan zararlı içerik, kullanıcının onayıyla MySQL 8'in native
 *     `REGEXP_REPLACE()` fonksiyonuyla YERİNDE (in-place) temizlenir —
 *     sadece eşleşen imza metni kaldırılır, satırın geri kalanı dokunulmadan
 *     kalır.
 */
import { db } from "@/lib/db";
import { securityScan, wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { randomBytes } from "crypto";
import { connectCoolifyServerSSH, execWithTimeout } from "@/lib/ssh";
import { getHostingStackInfo, resolveOlsContainer, olsDocRoot } from "@/lib/shared-hosting";
import { runWpCliOnContainer } from "@/lib/wp-cli";
import { DB_MALWARE_SIGNATURES, phpStringLiteral } from "@/lib/malware-signatures";
import { sendAlert } from "@/lib/alerts";
import type { NodeSSH } from "node-ssh";

const CLAMAV_INSTALL_TIMEOUT_MS = 15 * 60 * 1000; // 15 dk (ilk kurulumda freshclam indirmesi)
const FILE_SCAN_TIMEOUT_MS = 60 * 60 * 1000;       // 1 saat (büyük medya kütüphaneleri için)
const SCAN_WATCHDOG_MS = 90 * 60 * 1000;           // tüm taramayı saran genel üst sınır
const QUARANTINE_DIR = "/var/www/vhosts/_quarantine";

export interface Finding {
  source: "file" | "database";
  path?: string;
  table?: "posts" | "options";
  signature: string;
  action: "quarantined" | "cleaned" | "reported";
  matchCount?: number;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} zaman aşımına uğradı (${Math.round(ms / 60000)} dk)`)),
      ms
    );
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

/**
 * Uzun sürebilen bir adım boyunca ("Dosya taraması başlıyor..." dedikten
 * sonra sessizce beklemek yerine) her `intervalMs`'de bir "hâlâ çalışıyor"
 * log satırı ekler. `ssh.execCommand` sonuç dönene kadar ARA ÇIKTI vermediği
 * için (node-ssh varsayılan davranışı) kullanıcıya "donmuş" gibi görünen asıl
 * sebep buydu — bu, kullanıcıdan gelen gerçek bug raporuna göre eklendi.
 */
function withHeartbeat<T>(
  promise: Promise<T>,
  onLog: (msg: string) => Promise<void>,
  label: string,
  intervalMs = 60_000
): Promise<T> {
  const startedAt = Date.now();
  const timer = setInterval(() => {
    const mins = Math.round((Date.now() - startedAt) / 60000);
    onLog(`${label} hâlâ çalışıyor (${mins} dk geçti, uzun sürebilir — sabırla bekleyin)...`).catch(() => {});
  }, intervalMs);
  return promise.finally(() => clearInterval(timer));
}

/**
 * ClamAV `clamscan` binary'sini (yoksa apt-get ile) VE virüs veritabanını
 * (yoksa freshclam ile) ayrı ayrı kontrol edip kurar.
 *
 * ÖNEMLİ (gerçek bug'dan öğrenildi): Önceki sürümde binary + freshclam TEK
 * bir `&&` zincirinde ve `freshclam ... || true` ile çalıştırılıyordu — bu,
 * freshclam sunucuya (database.clamav.net) ağ erişimi olmadığı için ANINDA
 * başarısız olsa bile hata YUTULUYORDU ve `clamscan` binary'si kurulu
 * olduğu için `ensureClamAvInstalled` "kuruldu" diye log basıp geçiyordu.
 * Sonucunda `clamscan` çalıştırıldığında elinde HİÇ virüs veritabanı
 * olmadığından ya anında hata veriyor ya da (bazı ortamlarda) veritabanı
 * yolunu bulmaya çalışırken uzun süre asılı kalabiliyordu — kullanıcıya
 * "Dosya taraması başlıyor" satırında sonsuza kadar takılı görünüyordu.
 * Şimdi: (1) binary kurulumu ve (2) veritabanı indirme AYRI adımlar, (2)
 * adımı SONRASINDA veritabanı dosyalarının GERÇEKTEN var olduğu diskte
 * doğrulanıyor — yoksa net bir hata fırlatılıyor (sessizce yutulmuyor).
 */
async function ensureClamAvInstalled(
  ssh: NodeSSH,
  container: string,
  onLog: (msg: string) => Promise<void>
): Promise<void> {
  const hasBinary = async () =>
    (await ssh.execCommand(`docker exec ${container} sh -c 'command -v clamscan >/dev/null 2>&1 && echo OK || echo MISSING'`)).stdout.trim() === "OK";

  if (!(await hasBinary())) {
    await onLog("ClamAV paketi bulunamadı, kuruluyor (apt-get)...");
    const install = await withHeartbeat(
      execWithTimeout(
        ssh,
        `docker exec -u 0 ${container} sh -c "apt-get update -qq >/dev/null 2>&1 && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq clamav >/dev/null 2>&1"`,
        CLAMAV_INSTALL_TIMEOUT_MS,
        "ClamAV paket kurulumu"
      ),
      onLog,
      "ClamAV paket kurulumu"
    );
    if (!(await hasBinary())) {
      throw new Error(`ClamAV kurulumu başarısız oldu: ${(install.stderr || install.stdout || "bilinmeyen hata").slice(0, 300)}`);
    }
    await onLog("ClamAV paketi kuruldu.");
  }

  const dbFileCount = async () => {
    const res = await ssh.execCommand(
      `docker exec ${container} sh -c 'ls -1 /var/lib/clamav/*.cvd /var/lib/clamav/*.cld 2>/dev/null | wc -l'`
    );
    return parseInt(res.stdout.trim(), 10) || 0;
  };

  if ((await dbFileCount()) === 0) {
    await onLog("Virüs veritabanı bulunamadı, indiriliyor (freshclam — birkaç dakika sürebilir)...");
    await withHeartbeat(
      execWithTimeout(
        ssh,
        `docker exec -u 0 ${container} freshclam --quiet`,
        CLAMAV_INSTALL_TIMEOUT_MS,
        "Virüs veritabanı indirme (freshclam)"
      ).catch((e) => ({ code: 1, stdout: "", stderr: e instanceof Error ? e.message : String(e) })),
      onLog,
      "Virüs veritabanı indirme"
    );
    if ((await dbFileCount()) === 0) {
      throw new Error(
        "Virüs veritabanı indirilemedi (freshclam başarısız). Sunucunun database.clamav.net adresine internet/DNS erişimi olduğundan emin olun."
      );
    }
    await onLog("Virüs veritabanı indirildi.");
  }
}

interface FileScanResult {
  filesScanned: number | null;
  findings: Finding[];
}

/** Bir sitenin docroot'unu ClamAV ile tarar — bulunan zararlı dosyalar otomatik karantinaya taşınır. */
async function scanSiteFiles(
  ssh: NodeSSH,
  container: string,
  domain: string,
  onLog: (msg: string) => Promise<void>
): Promise<FileScanResult> {
  await ensureClamAvInstalled(ssh, container, onLog);
  const docRoot = olsDocRoot(domain);
  await ssh.execCommand(`docker exec -u 0 ${container} mkdir -p ${QUARANTINE_DIR}`);

  await onLog(`Dosya taraması başlıyor: ${docRoot} (dosya sayısına göre birkaç dakika sürebilir)`);
  const { code, stdout, stderr } = await withHeartbeat(
    execWithTimeout(
      ssh,
      `docker exec -u 0 ${container} clamscan -r --infected -o --move=${QUARANTINE_DIR} '${docRoot}'`,
      FILE_SCAN_TIMEOUT_MS,
      "ClamAV dosya taraması"
    ),
    onLog,
    "Dosya taraması"
  );
  // clamscan exit kodları: 0 = temiz, 1 = enfekte dosya bulundu (taşındı), >=2 = hata
  if (code !== null && code >= 2) {
    throw new Error(`ClamAV tarama hatası (exit ${code}): ${(stderr || stdout).slice(0, 500)}`);
  }

  const findings: Finding[] = [];
  for (const line of stdout.split("\n")) {
    const m = line.match(/^(.+): (.+) FOUND$/);
    if (m) findings.push({ source: "file", path: m[1].trim(), signature: m[2].trim(), action: "quarantined" });
  }
  const scannedMatch = stdout.match(/Scanned files:\s*(\d+)/i);
  const filesScanned = scannedMatch ? parseInt(scannedMatch[1], 10) : null;

  if (findings.length > 0) {
    await onLog(`⚠ ${findings.length} zararlı dosya bulundu ve karantinaya alındı (${QUARANTINE_DIR})`);
  } else {
    await onLog("Dosya taraması temiz — zararlı yazılım bulunamadı");
  }
  return { filesScanned, findings };
}

/**
 * DB'deki bilinen zararlı-kod imzalarını tarar; `autoClean` true ise bulunan
 * eşleşmeleri MySQL `REGEXP_REPLACE()` ile yerinde temizler.
 * Aynı açık SSH bağlantısı (dosya taramasında zaten açılan) yeniden
 * kullanılır — her `wp eval` çağrısı için yeni bir SSH bağlantısı AÇILMAZ
 * (bir site için ~65 çağrıya kadar çıkabilir, bağlantı tekrar kullanımı
 * tarama süresini ciddi ölçüde kısaltır).
 */
async function scanSiteDatabase(
  ssh: NodeSSH,
  container: string,
  docRoot: string,
  autoClean: boolean,
  onLog: (msg: string) => Promise<void>
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const runEval = (code: string) => runWpCliOnContainer(ssh, container, docRoot, ["eval", code]);

  const probe = await runEval("echo 1;").catch(() => null);
  if (!probe || probe.code !== 0 || probe.stdout.trim() !== "1") {
    await onLog("DB taraması atlandı: 'wp eval' çalıştırılamadı (PHP eval() devre dışı olabilir)");
    return findings;
  }

  const tables: Array<{ key: "posts" | "options"; columns: string[] }> = [
    { key: "posts", columns: ["post_content", "post_content_filtered"] },
    { key: "options", columns: ["option_value"] },
  ];

  for (const sig of DB_MALWARE_SIGNATURES) {
    const p = phpStringLiteral(sig.pattern);
    for (const t of tables) {
      const whereClause = t.columns.map((c) => `${c} REGEXP %s`).join(" OR ");
      const placeholders = t.columns.map(() => "$p").join(", ");
      const countPhp =
        `global $wpdb; $p=${p}; ` +
        `echo (int)$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$wpdb->${t.key}} WHERE ${whereClause}", ${placeholders}));`;
      const countRes = await runEval(countPhp).catch(() => null);
      const count = countRes ? parseInt((countRes.stdout || "0").trim(), 10) || 0 : 0;
      if (count === 0) continue;

      await onLog(`⚠ DB (${t.key}): "${sig.label}" — ${count} kayıtta bulundu`);
      let action: "cleaned" | "reported" = "reported";
      if (autoClean) {
        const setClause = t.columns.map((c) => `${c} = REGEXP_REPLACE(${c}, %s, '')`).join(", ");
        const cleanPlaceholders = [...t.columns.map(() => "$p"), ...t.columns.map(() => "$p")].join(", ");
        // PHP serialize() edilmiş option değerlerinde (a:/O:/s:...) metin silmek
        // string uzunluk önekini (s:NN:) bozar → WP unserialize edemez ve option
        // (ör. tüm widget'lar) tamamen kaybolur. Bu satırlar yerinde temizlenmez,
        // sadece raporlanır.
        const serializedGuard = t.key === "options" ? ` AND option_value NOT REGEXP '^[aOsCbid]:[0-9]*[:;]'` : "";
        const cleanPhp =
          `global $wpdb; $p=${p}; ` +
          `echo (int)$wpdb->query($wpdb->prepare("UPDATE {$wpdb->${t.key}} SET ${setClause} WHERE (${whereClause})${serializedGuard}", ${cleanPlaceholders}));`;
        const cleanRes = await runEval(cleanPhp).catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
        if (cleanRes.code === 0) {
          action = "cleaned";
          await onLog(`  → Temizlendi (${cleanRes.stdout.trim() || 0} satır güncellendi)`);
        } else {
          await onLog(`  → Temizleme başarısız: ${(cleanRes.stderr || cleanRes.stdout).slice(0, 200)}`);
        }
      }
      findings.push({ source: "database", table: t.key, signature: sig.label, action, matchCount: count });
    }
  }
  return findings;
}

async function appendLogFactory(scanId: string) {
  const lines: string[] = [];
  return async (msg: string) => {
    lines.push(`[${new Date().toISOString()}] ${msg}`);
    await db.update(securityScan)
      .set({ logs: lines.join("\n").slice(-30000) })
      .where(eq(securityScan.id, scanId))
      .catch(() => {});
  };
}

/** Tek bir site için tarama kaydı oluşturur ve gerçek taramayı çalıştırır (await edilebilir). */
async function performScan(
  scanId: string,
  site: { id: string; domain: string },
  autoCleanDb: boolean
): Promise<void> {
  const appendLog = await appendLogFactory(scanId);

  const run = async () => {
    const stack = await getHostingStackInfo();
    if (!stack) throw new Error("Paylaşımlı Hosting Container bağlı değil");

    let fileFindings: Finding[] = [];
    let dbFindings: Finding[] = [];
    let filesScanned: number | null = null;
    const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
    try {
      const container = await resolveOlsContainer(ssh, stack);
      const result = await scanSiteFiles(ssh, container, site.domain, appendLog);
      fileFindings = result.findings;
      filesScanned = result.filesScanned;

      await appendLog("Veritabanı taraması başlıyor...");
      dbFindings = await scanSiteDatabase(ssh, container, olsDocRoot(site.domain), autoCleanDb, appendLog);
    } finally {
      ssh.dispose();
    }

    const allFindings = [...fileFindings, ...dbFindings];
    const threatsFound = fileFindings.length;
    const dbThreatsFound = dbFindings.reduce((s, f) => s + (f.matchCount ?? 0), 0);
    const dbThreatsCleaned = dbFindings.filter((f) => f.action === "cleaned").reduce((s, f) => s + (f.matchCount ?? 0), 0);

    await db.update(securityScan).set({
      status: "completed",
      filesScanned,
      threatsFound,
      threatsQuarantined: threatsFound, // clamscan --move her zaman taşır
      dbThreatsFound,
      dbThreatsCleaned,
      findings: JSON.stringify(allFindings),
      completedAt: new Date(),
    }).where(eq(securityScan.id, scanId));

    await appendLog(`Tarama tamamlandı — ${threatsFound} zararlı dosya, ${dbThreatsFound} zararlı DB kaydı bulundu (${dbThreatsCleaned} otomatik temizlendi)`);

    if (allFindings.length > 0) {
      await sendAlert({
        event: "malwareFound",
        title: `Zararlı yazılım bulundu: ${site.domain}`,
        body: `${threatsFound} dosya karantinaya alındı, ${dbThreatsFound} veritabanı kaydında zararlı içerik bulundu (${dbThreatsCleaned} otomatik temizlendi).`,
        level: "error",
      }).catch(() => {});
    }
  };

  try {
    await withTimeout(run(), SCAN_WATCHDOG_MS, "Güvenlik taraması");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await appendLog(`HATA: ${msg}`);
    await db.update(securityScan)
      .set({ status: "failed", errorMessage: msg, completedAt: new Date() })
      .where(eq(securityScan.id, scanId))
      .catch(() => {});
    throw err;
  }
}

export interface RunScanOptions {
  siteId: string;
  triggeredBy: "manual" | "scheduled";
  autoCleanDb: boolean;
}

/**
 * Tek bir site için tarama başlatır — DB satırını hemen oluşturur ve
 * taramayı ARKA PLANDA (fire-and-forget) çalıştırır, `scanId`'yi hemen döner
 * (API route'un kullanıcıya beklemeden cevap dönmesi için).
 */
export async function runSecurityScan(options: RunScanOptions): Promise<string> {
  const { siteId, triggeredBy, autoCleanDb } = options;
  const site = await db.query.wpSite.findFirst({ where: eq(wpSite.id, siteId) });
  if (!site) throw new Error(`Site bulunamadı: ${siteId}`);

  const scanId = randomBytes(16).toString("hex");
  await db.insert(securityScan).values({
    id: scanId, siteId, status: "running", triggeredBy,
    threatsFound: 0, threatsQuarantined: 0, dbThreatsFound: 0, dbThreatsCleaned: 0,
    createdAt: new Date(), logs: "",
  });

  performScan(scanId, site, autoCleanDb).catch(() => {}); // hata zaten performScan içinde DB'ye/log'a yazıldı

  return scanId;
}

/**
 * TÜM siteler için sırayla (paralel DEĞİL — aynı paylaşımlı container'ı
 * aşırı yüklememek için) tarama başlatır. Cron job VE "Tümünü Tara" butonu
 * tarafından kullanılır.
 */
export async function runAllSecurityScans(triggeredBy: "manual" | "scheduled", autoCleanDb: boolean): Promise<void> {
  const sites = await db.select().from(wpSite);
  for (const site of sites) {
    const scanId = randomBytes(16).toString("hex");
    await db.insert(securityScan).values({
      id: scanId, siteId: site.id, status: "running", triggeredBy,
      threatsFound: 0, threatsQuarantined: 0, dbThreatsFound: 0, dbThreatsCleaned: 0,
      createdAt: new Date(), logs: "",
    });
    await performScan(scanId, site, autoCleanDb).catch((err) => {
      console.error(`[security] Tarama başarısız (${site.domain}):`, err);
    });
  }
}
