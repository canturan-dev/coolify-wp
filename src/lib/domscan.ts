/**
 * DomScan API (domscan.net) — Domain WHOIS takibi.
 * Kullanım: site domainlerinin kalan kullanım süresini (expiry_date) ve
 * nameserver (NS) kayıtlarını periyodik olarak çekip wp_site tablosuna
 * kaydeder. Panel üzerinden manuel "Yeniden Kontrol Et" veya haftalık
 * cron (bkz. cron.ts) ile tetiklenir.
 *
 * Auth: `X-API-Key` header (bkz. https://domscan.net/docs/authentication).
 * WHOIS lookup 2 kredi tüketir, ücretsiz plan ayda 10.000 kredi verir —
 * bu yüzden her sekme açılışında değil, sadece manuel/haftalık tetiklemede
 * canlı sorgu yapılır; diğer zamanlarda DB'deki son sonuç gösterilir.
 *
 * ÖZEL DURUM — `.tr` domainler (Faz 21.1): DomScan API, `xxx.com.tr` /
 * `xxx.net.tr` gibi ikinci seviye `.tr` uzantılarını "Invalid domain format"
 * hatasıyla reddediyor (doğrulandı — test.tr çalışıyor, trakya.com.tr
 * çalışmıyor). Türkiye'de en yaygın kurumsal uzantı `.com.tr` olduğu için
 * TÜM `.tr` domainler bu modülde DomScan'e gitmeden doğrudan TRABİS'in
 * resmi WHOIS sunucusuna (`whois.trabis.gov.tr:43`, ham WHOIS/RFC 3912
 * protokolü, Node `net` ile — ek paket/binary gerektirmez, DomScan
 * kredisi de tüketmez) sorgulanıyor.
 */
import { db } from "@/lib/db";
import { appSettings, wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getConfig } from "@/lib/config";
import * as net from "net";

const DOMSCAN_BASE_URL = "https://domscan.net";
const DOMSCAN_STATUS_KEY = "domscan_connection_status";
const TRABIS_WHOIS_HOST = "whois.trabis.gov.tr";
const TRABIS_WHOIS_PORT = 43;

interface DomscanErrorObj { code?: string; message?: string; suggestion?: string }
interface DomscanWhoisResponse {
  registered?: boolean;
  registrar?: string;
  expiry_date?: string;
  nameservers?: string[];
  // DomScan bazı durumlarda `error` alanını STRING değil, {code,message,suggestion}
  // OBJESİ olarak dönüyor (ör. desteklenmeyen domain formatı). Bunu doğrudan
  // `new Error(json.error)`'a vermek "[object Object]" hatasına sebep oluyordu
  // (kullanıcı raporu) — artık extractDomscanError() ile güvenli çıkarılıyor.
  error?: string | DomscanErrorObj;
  message?: string;
}

/** `error` alanı string ya da {code,message,suggestion} objesi olabilir —
 * her durumda okunabilir bir Türkçe/orijinal mesaj döner (asla "[object Object]"). */
function extractDomscanError(json: DomscanWhoisResponse, status: number): string {
  const err = json.error;
  if (typeof err === "string" && err) return err;
  if (err && typeof err === "object") {
    const parts = [err.message, err.suggestion].filter(Boolean);
    if (parts.length) return parts.join(" — ");
    if (err.code) return err.code;
  }
  if (json.message) return json.message;
  return `DomScan HTTP ${status}`;
}

async function getApiKey(): Promise<string> {
  const cfg = await getConfig();
  const key = cfg.domscanApiKey?.trim();
  if (!key) throw new Error("DomScan API Key ayarlanmamış. Ayarlar > Domain Takibi sayfasından girin.");
  return key;
}

/** AbortController ile timeout korumalı fetch — ağ kesintisinde sonsuza kadar asılı kalmasın. */
async function domscanFetch(path: string, apiKey: string, timeoutMs = 15000): Promise<DomscanWhoisResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${DOMSCAN_BASE_URL}${path}`, {
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
      signal: controller.signal,
    });
    const text = await res.text();
    let json: DomscanWhoisResponse = {};
    try { json = text ? JSON.parse(text) : {}; } catch { /* boş/geçersiz body */ }
    if (!res.ok) {
      throw new Error(extractDomscanError(json, res.status));
    }
    return json;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`DomScan isteği zaman aşımına uğradı (${timeoutMs / 1000}s)`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ─── .tr domainler için TRABİS ham WHOIS sorgusu ────────────────────── */

function isTrDomain(domain: string): boolean {
  return /\.tr$/i.test(domain.trim());
}

/** RFC 3912 ham WHOIS (port 43) — `whois.trabis.gov.tr` sorgusu. Node'un
 * yerleşik `net` modülüyle, ek paket/binary gerekmeden. */
async function queryTrabisWhois(domain: string, timeoutMs = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let data = "";
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`TRABİS WHOIS isteği zaman aşımına uğradı (${timeoutMs / 1000}s)`));
    }, timeoutMs);
    socket.setTimeout(timeoutMs);
    socket.connect(TRABIS_WHOIS_PORT, TRABIS_WHOIS_HOST, () => {
      socket.write(domain + "\r\n");
    });
    socket.on("data", (chunk) => { data += chunk.toString("utf-8"); });
    socket.on("end", () => { clearTimeout(timer); resolve(data); });
    socket.on("close", () => { clearTimeout(timer); resolve(data); });
    socket.on("error", (err) => { clearTimeout(timer); reject(err); });
    socket.on("timeout", () => { clearTimeout(timer); socket.destroy(); reject(new Error(`TRABİS WHOIS bağlantısı zaman aşımına uğradı (${timeoutMs / 1000}s)`)); });
  });
}

const TR_MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** TRABİS'in "YYYY-Mon-DD" formatını (ör. "2026-Oct-11") DETERMİNİSTİK olarak
 * UTC'ye çevirir — `new Date("2026-Oct-11")` container'ın sistem saat dilimine
 * göre yerel saat olarak yorumlanıyor (V8 lenient parser), bu da container TZ
 * ayarına bağlı olarak gün sınırını kaydırabiliyordu (testing agent bulgusu). */
function parseTrabisDate(value: string): string | null {
  const m = value.match(/^(\d{4})-([A-Za-z]{3})-(\d{1,2})$/);
  if (!m) return null;
  const month = TR_MONTHS[m[2].toLowerCase()];
  if (month === undefined) return null;
  const d = new Date(Date.UTC(Number(m[1]), month, Number(m[3])));
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/** TRABİS'in düz metin WHOIS çıktısını ayrıştırır. Örnek format:
 *  ```
 *  ** Domain Name: trakya.com.tr
 *  ** Registrar:
 *  Organization Name  : ODTÜ GELİŞTİRME VAKFI ...
 *  ** Domain Servers:
 *  ns1.turkeydns.net
 *  ns2.turkeydns.net
 *  ** Additional Info:
 *  Created on..............: 2004-Oct-12.
 *  Expires on..............: 2026-Oct-11.
 *  ```
 *  Kayıtlı değilse: "No match found for {domain}" döner. */
function parseTrabisWhois(raw: string): DomainWhoisInfo {
  if (/no match found/i.test(raw)) {
    return { registrar: null, expiryDate: null, nameServers: [] };
  }

  const registrarMatch = raw.match(/Organization Name\s*:\s*(.+)/i);
  const registrar = registrarMatch ? registrarMatch[1].trim() : null;

  let expiryDate: string | null = null;
  const expiresMatch = raw.match(/Expires on\.*\s*:\s*([0-9]{4}-[A-Za-z]{3}-[0-9]{1,2})/i);
  if (expiresMatch) {
    expiryDate = parseTrabisDate(expiresMatch[1]);
  }

  const nameServers: string[] = [];
  const serversBlockMatch = raw.match(/\*\*\s*Domain Servers:\s*\r?\n([\s\S]*?)(?:\r?\n\s*\r?\n|\*\*)/i);
  if (serversBlockMatch) {
    for (const line of serversBlockMatch[1].split(/\r?\n/)) {
      const t = line.trim();
      if (t) nameServers.push(t);
    }
  }

  return { registrar, expiryDate, nameServers };
}

async function fetchTrDomainWhois(domain: string): Promise<DomainWhoisInfo> {
  const raw = await queryTrabisWhois(domain);
  return parseTrabisWhois(raw);
}

/* ─── Bağlantı testi + kalıcı durum kaydı ────────────────────────────── */

export async function saveDomscanStatus(ok: boolean, error?: string): Promise<void> {
  const value = JSON.stringify({ ok, error: error ?? null, checkedAt: new Date().toISOString() });
  await db
    .insert(appSettings)
    .values({ key: DOMSCAN_STATUS_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function getDomscanStatus(): Promise<{ ok: boolean; error: string | null; checkedAt: string | null }> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, DOMSCAN_STATUS_KEY));
  if (!row?.value) return { ok: false, error: null, checkedAt: null };
  try {
    return JSON.parse(row.value);
  } catch {
    return { ok: false, error: null, checkedAt: null };
  }
}

/** Verilen (veya kayıtlı) API Key ile bağlantıyı test eder, sonucu kalıcı olarak kaydeder. */
export async function testDomscanConnection(apiKeyOverride?: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const apiKey = apiKeyOverride?.trim() || (await getApiKey());
    await domscanFetch(`/v1/whois?domain=example.com`, apiKey, 10000);
    await saveDomscanStatus(true);
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Bağlantı hatası";
    await saveDomscanStatus(false, error);
    return { ok: false, error };
  }
}

/* ─── Tek domain için WHOIS sorgusu ──────────────────────────────────── */

export interface DomainWhoisInfo {
  registrar: string | null;
  expiryDate: string | null;   // ISO
  nameServers: string[];
}

export async function fetchDomainWhois(domain: string): Promise<DomainWhoisInfo> {
  // DomScan API .com.tr/.net.tr gibi ikinci seviye .tr uzantılarını
  // desteklemiyor (bkz. dosya başındaki not) — TÜM .tr domainler için
  // doğrudan TRABİS'in resmi WHOIS sunucusu kullanılıyor (API key gerekmez,
  // DomScan kredisi tüketmez).
  if (isTrDomain(domain)) {
    return fetchTrDomainWhois(domain);
  }
  const apiKey = await getApiKey();
  const data = await domscanFetch(`/v1/whois?domain=${encodeURIComponent(domain)}`, apiKey, 15000);
  return {
    registrar: data.registrar ?? null,
    expiryDate: data.expiry_date ?? null,
    nameServers: Array.isArray(data.nameservers) ? data.nameservers : [],
  };
}

/** Bir sitenin domain WHOIS bilgisini canlı olarak çeker ve wp_site satırını günceller. */
export async function refreshSiteDomainInfo(siteId: string): Promise<DomainWhoisInfo> {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, siteId));
  if (!site) throw new Error("Site bulunamadı");

  const now = new Date();
  try {
    const info = await fetchDomainWhois(site.domain);
    await db
      .update(wpSite)
      .set({
        domainRegistrar: info.registrar,
        domainExpiryDate: info.expiryDate ? new Date(info.expiryDate) : null,
        domainNameServers: JSON.stringify(info.nameServers),
        domainLastCheckedAt: now,
        domainCheckError: null,
        updatedAt: now,
      })
      .where(eq(wpSite.id, siteId));
    return info;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(wpSite)
      .set({ domainLastCheckedAt: now, domainCheckError: message, updatedAt: now })
      .where(eq(wpSite.id, siteId));
    throw err;
  }
}

/** Tüm siteler için haftalık toplu WHOIS yenilemesi (cron). Kredi tasarrufu için
 * siteler arasında küçük bir gecikme bırakır (rate limit / burst koruması). */
export async function refreshAllSitesDomainInfo(): Promise<{ ok: number; failed: number }> {
  const sites = await db.select().from(wpSite);
  let ok = 0, failed = 0;
  for (const site of sites) {
    try {
      await refreshSiteDomainInfo(site.id);
      ok++;
    } catch (err) {
      failed++;
      console.error(`[DomScan] ${site.domain} WHOIS kontrolü başarısız:`, err);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { ok, failed };
}
