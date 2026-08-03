/**
 * Site nesnesine bakarak WP-CLI komutunu doğru container/path üzerinde
 * çalıştırır (Paylaşımlı Hosting Container — OpenLiteSpeed,
 * /var/www/vhosts/{domain}/html).
 *
 * Faz 20 kod temizliği: eski "hostingMode: coolify" (site-başına-container)
 * dalı kaldırıldı — tüm siteler artık "shared" modda, o dal hiç çalışmıyordu.
 *
 * Tüm site-yönetimi route'ları (cache, plugins, themes, updates, maintenance,
 * info) bu fonksiyonu kullanmalı.
 */
import { runWpCliOnContainer, type WpCliResult } from "@/lib/wp-cli";
import { getHostingStackInfo, olsDocRoot, resolveOlsContainer } from "@/lib/shared-hosting";
import { connectCoolifyServerSSH } from "@/lib/ssh";
import type { NodeSSH } from "node-ssh";

export interface SiteForWpCli {
  domain: string;
}

/**
 * Açık bir SSH bağlantısı üzerinden, site için OLS container adını ve
 * doküman kök yolunu döner. NOT: SSH bağlantısının zaten
 * stack.coolifyServerIp'ye açılmış olduğu varsayılır (çağıran taraf sorumlu).
 */
export async function resolveSiteContainer(
  ssh: NodeSSH,
  site: SiteForWpCli
): Promise<{ container: string; docRoot: string }> {
  const stack = await getHostingStackInfo();
  if (!stack) throw new Error("Paylaşımlı Hosting Container bağlı değil");
  return { container: await resolveOlsContainer(ssh, stack), docRoot: olsDocRoot(site.domain) };
}

export async function runWpCliForSite(site: SiteForWpCli, args: string[]): Promise<WpCliResult> {
  const stack = await getHostingStackInfo();
  if (!stack) throw new Error("Paylaşımlı Hosting Container bağlı değil");
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);
    return await runWpCliOnContainer(ssh, olsContainer, olsDocRoot(site.domain), args);
  } finally {
    ssh.dispose();
  }
}

/**
 * WP-CLI'nin `--format=json` çıktısına, bazı eklentilerin PHP uyarı/bildirimlerini
 * (deprecated fonksiyon vb.) veya WP-CLI'nin kendi ek satırlarını STDOUT'a
 * karıştırması nedeniyle JSON'dan ÖNCE/SONRA fazladan metin eklenebiliyor
 * (örn. "wp plugin list"/"wp user list" — canlıda gözlemlendi, 2026-07-06).
 * Önce V8'in kendi hata mesajındaki ("...after JSON at position N") kesin
 * pozisyonunu kullanarak sondaki fazlalığı KESİN olarak buluyoruz (bu, gerçek
 * gözlemlenen tüm vakalar — garbage metninde köşeli parantez olsa bile
 * çalışır). Bulunamazsa (örn. baştaki fazlalık) ilk `[`/`{` ile son eşleşen
 * `]`/`}` arasını alan basit bir yedek yönteme düşer.
 */
export function extractJson(raw: string): string {
  try {
    JSON.parse(raw);
    return raw;
  } catch (e) {
    const posMatch = e instanceof Error ? e.message.match(/position (\d+)/) : null;
    if (posMatch) {
      const truncated = raw.slice(0, parseInt(posMatch[1], 10));
      try {
        JSON.parse(truncated);
        return truncated;
      } catch {
        // sondan kesme de işe yaramadı — aşağıdaki köşeli parantez yöntemine düş
      }
    }
  }
  const start = raw.search(/[[{]/);
  if (start === -1) return raw;
  const closeChar = raw[start] === "[" ? "]" : "}";
  const end = raw.lastIndexOf(closeChar);
  return end === -1 || end < start ? raw : raw.slice(start, end + 1);
}

/** runWpCliForSite + JSON parse (--format=json otomatik eklenir) */
export async function runWpCliJsonForSite<T>(site: SiteForWpCli, args: string[]): Promise<T | null> {
  let output = "";
  try {
    const result = await runWpCliForSite(site, [...args, "--format=json"]);
    if (result.code !== 0 && result.code !== null) {
      console.error(`WP-CLI error (exit ${result.code}):`, result.stderr || result.stdout);
      return null;
    }
    output = result.stdout.trim();
    if (!output) return null;
    try {
      return JSON.parse(output) as T;
    } catch {
      // Doğrudan parse başarısız — muhtemelen JSON'a karışmış fazladan metin var,
      // ayıklayıp tekrar dene.
      return JSON.parse(extractJson(output)) as T;
    }
  } catch (err) {
    console.error(
      "WP-CLI JSON parse error:", err instanceof Error ? err.message : String(err),
      "| ham çıktı (ilk 500 karakter):", output.slice(0, 500)
    );
    return null;
  }
}

/** Plugin/tema silme: docker exec -u root rm -rf ile doğrudan siler (WP_Filesystem bypass) */
export async function forceDeleteWpAssetForSite(
  site: SiteForWpCli,
  type: "plugin" | "theme",
  slug: string
): Promise<WpCliResult> {
  const safeSlug = slug.replace(/[^a-z0-9_-]/gi, "");
  if (!safeSlug) return { stdout: "", stderr: "Geçersiz slug", code: 1 };

  const stack = await getHostingStackInfo();
  if (!stack) throw new Error("Paylaşımlı Hosting Container bağlı değil");
  const dir = `${olsDocRoot(site.domain)}/wp-content/${type === "plugin" ? "plugins" : "themes"}/${safeSlug}`;
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const olsContainer = await resolveOlsContainer(ssh, stack);
    const result = await ssh.execCommand(`docker exec -u 0 ${olsContainer} rm -rf ${dir}`);
    return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", code: result.code };
  } finally {
    ssh.dispose();
  }
}
