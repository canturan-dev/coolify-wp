/**
 * Domain normalizasyonu — kullanıcı "https://site.com/", "site.com/abc" veya
 * "SITE.COM" yazsa bile sistemde her zaman temiz "site.com" formatı kullanılır.
 * Sondaki "/" yüzünden yanlış kurulum yapılması bu katmanda kalıcı olarak çözülür.
 */
export function normalizeDomain(input: string): string {
  let d = (input || "").trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, ""); // https:// vb. protokol
  d = d.split("/")[0].split("?")[0].split("#")[0]; // path / query / fragment
  d = d.replace(/:\d+$/, ""); // port
  d = d.replace(/^\.+|\.+$/g, ""); // baştaki/sondaki noktalar

  if (!d) throw new Error("Domain boş olamaz");
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(d)) {
    throw new Error(`Geçersiz domain: "${input}". Örnek format: site.com veya blog.site.com`);
  }
  return d;
}
