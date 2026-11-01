/**
 * WP-CLI runner — docker exec yaklaşımı
 *
 * ## Önceki sorun (`docker run wordpress:cli --volumes-from`)
 * Ayrı bir imaj container'ı olarak çalışırken PHP kullanıcısı (wordpress:cli içindeki)
 * ile dosya sahibi (www-data, WordPress container'ından gelen volume) UID uyuşmazlığı
 * yaşıyordu:
 *   - update / install → "Klasör oluşturulamadı /wp-content/upgrade/..."
 *   - delete           → "plugin could not be deleted"
 *
 * ## Yeni yaklaşım (docker exec)
 * 1. wordpress:cli imajından `wp` binary'sini WordPress container'ına pipe ile kopyala
 *    (tek seferlik, container yeniden başlayana kadar kalıcı, internet gerekmez).
 * 2. `docker exec -u www-data` ile doğrudan container içinde çalıştır.
 *
 * Avantajlar:
 *   - www-data == dosya sahibi  → tüm yazma işlemleri çalışır (update, install…)
 *   - Aynı ağ namespace        → DB hostname'i zaten çözülüyor
 *   - Aynı env vars            → table prefix, DB kimlik bilgileri doğru
 *   - Ekstra network/volume    → gerekmez
 */

import { NodeSSH } from "node-ssh";

export interface WpCliResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

/**
 * WordPress container'ına wp binary'sini kopyala (gerekirse).
 * `docker run --rm wordpress:cli cat /usr/local/bin/wp` çıktısını
 * `docker exec -i` ile container'a pipe eder — internet erişimi gerekmez.
 *
 * Binary zaten varsa (~100 ms kontrol) işlem atlanır.
 */
async function ensureWpCli(ssh: NodeSSH, wpContainer: string): Promise<void> {
  const check = await ssh.execCommand(
    `docker exec ${wpContainer} sh -c "test -x /usr/local/bin/wp && echo OK || echo MISSING"`
  );
  if (check.stdout.trim() === "OK") return;

  console.log(`[WP-CLI] Copying wp binary into ${wpContainer}...`);
  const install = await ssh.execCommand(
    `docker run --rm wordpress:cli cat /usr/local/bin/wp | ` +
    `docker exec -i -u root ${wpContainer} sh -c ` +
    `"cat > /usr/local/bin/wp && chmod +x /usr/local/bin/wp && echo DONE"`
  );
  if (install.code !== 0) {
    console.warn(`[WP-CLI] Install warning (${install.code}): ${install.stderr || install.stdout}`);
  } else {
    console.log(`[WP-CLI] wp binary installed in ${wpContainer}`);
  }
}

/**
 * WP-CLI komutunu VERİLEN container ve path üzerinde çalıştırır.
 * Paylaşımlı Hosting Container'da (OpenLiteSpeed, çoklu site) kullanılır —
 * container adı ve site path'i (/var/www/vhosts/{domain}/html) doğrudan verilir.
 *
 * Çağıran taraf SSH bağlantısını açıp kapatmaktan sorumludur (toplu işlemlerde
 * tek bağlantı paylaşmak için).
 */
export async function runWpCliOnContainer(
  ssh: NodeSSH,
  container: string,
  wpPath: string,
  args: string[]
): Promise<WpCliResult> {
  await ensureWpCli(ssh, container);

  const escapedArgs = args
    .map((a) => `'${a.replace(/'/g, "'\\''")}'`)
    .join(" ");

  // --user_pass / --admin_password gibi şifre argümanları loglara düz metin düşmesin
  const safeArgs = args.map((a) => a.replace(/^(--[\w-]*pass[\w-]*=).*/i, "$1***"));
  console.log(`[WP-CLI] (${container}) Running: wp ${safeArgs.join(" ")}`);
  const result = await ssh.execCommand(
    `docker exec -u www-data ${container} wp ${escapedArgs} --allow-root --path=${wpPath}`
  );

  if (result.code !== 0) {
    console.error(`[WP-CLI] Failed (exit ${result.code}): ${result.stderr || result.stdout}`);
  }

  return {
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    code: result.code,
  };
}
