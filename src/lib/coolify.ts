/**
 * Coolify API istemcisi.
 *
 * Faz 34 kod temizliği: eski "site-başına-container" akışında kullanıcı
 * önce bir Coolify Project + Server seçip panelin O SERVER'da yeni bir
 * "Application" oluşturmasını sağlıyordu (getProjects/getServers/
 * getServerInfo + /api/coolify/route.ts). Artık TÜM siteler önceden
 * kurulmuş TEK bir Paylaşımlı Hosting stack'ine (bkz. shared-hosting.ts)
 * yerleşiyor — bu proje/sunucu seçim akışı hiç çağrılmıyordu, kaldırıldı.
 */
import { getConfig } from "@/lib/config";

export async function coolifyFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const cfg = await getConfig();
  const apiUrl = cfg.coolifyApiUrl;
  const apiToken = cfg.coolifyApiToken;

  if (!apiUrl || !apiToken) {
    throw new Error("Coolify API URL veya token eksik. Ayarlar sayfasından yapılandırın.");
  }

  // Sondaki "/" (ör. "https://coolify.example.com/") çift slash'a yol açmasın
  const url = `${apiUrl.replace(/\/+$/, "")}/api/v1${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Coolify API Hatası (${res.status}): ${text}`);
  }

  return res.json() as Promise<T>;
}

export async function redeployService(serviceUuid: string) {
  return coolifyFetch(`/services/${serviceUuid}/restart`, { method: "POST" });
}

/**
 * "Application" tipi kaynaklar (ör. Git repo'dan veya "Docker Compose" build
 * pack'iyle deploy edilen kaynaklar) `/services/*` yerine `/applications/*`
 * endpoint'lerini kullanır. Paylaşımlı Hosting stack'i (docker-compose.allinone.yml)
 * kullanıcının Coolify kurulumuna göre HER İKİ tipte de deploy edilmiş olabilir —
 * bu yüzden panel bağlanma anında hangi tipte olduğunu tespit edip saklıyor
 * (bkz. shared-hosting.ts detectHostingStackResourceType).
 */
export async function getApplication<T = Record<string, unknown>>(uuid: string): Promise<T> {
  return coolifyFetch<T>(`/applications/${uuid}`);
}

export async function patchApplication(uuid: string, body: Record<string, unknown>) {
  return coolifyFetch(`/applications/${uuid}`, { method: "PATCH", body: JSON.stringify(body) });
}

export async function restartApplication(uuid: string) {
  return coolifyFetch(`/applications/${uuid}/restart`, { method: "POST" });
}

/**
 * Coolify API'nin docker_compose_raw alanı bazı servislerde düz YAML metin,
 * bazılarında (API ile oluşturulanlar) base64 olarak gelebilir.
 * Bu fonksiyon her iki durumu da ele alır.
 */
export function decodeComposeRaw(raw: string): { yaml: string; wasBase64: boolean } {
  // Düz YAML ise: "services:" veya "version:" içerir, genellikle '\n' barındırır
  if (raw.includes("services:") || (raw.includes("\n") && raw.includes(": "))) {
    return { yaml: raw, wasBase64: false };
  }
  // Base64 dene
  try {
    const decoded = Buffer.from(raw, "base64").toString("utf-8");
    if (decoded.includes("services:") || decoded.includes("image:")) {
      return { yaml: decoded, wasBase64: true };
    }
  } catch { /* ignore */ }
  // Fallback: düz metin kabul et
  return { yaml: raw, wasBase64: false };
}

// `_wasBase64` parametresi geriye dönük imza uyumluluğu için korunuyor (çağıranlar geçiyor)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function encodeComposeRaw(yaml: string, _wasBase64?: boolean): string {
  // Coolify PATCH her zaman base64 ister
  return Buffer.from(yaml, "utf-8").toString("base64");
}
