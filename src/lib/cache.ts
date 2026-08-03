/**
 * Basit sunucu-tarafı in-memory cache — TTL destekli
 *
 * WP-CLI komutları SSH + docker exec gerektirdiğinden her çağrı 5-15 sn sürer.
 * Bu cache sayesinde tekrar ziyarette veri anında döner; mutasyon (install/update/delete)
 * sonrası ilgili site cache'i otomatik temizlenir.
 *
 * Single-instance Next.js deployment için uygundur.
 * TTL varsayılanları:
 *   info     → 5 dk
 *   plugins  → 3 dk
 *   themes   → 5 dk
 *   updates  → 10 dk
 */

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

// Module-scope store — Next.js hot-reload'da yeniden oluşturulur (development'ta beklenen davranış)
const store = new Map<string, CacheEntry<unknown>>();

export const TTL = {
  INFO: 5 * 60_000,
  PLUGINS: 3 * 60_000,
  THEMES: 5 * 60_000,
  UPDATES: 10 * 60_000,
  USERS: 5 * 60_000,
} as const;

export function cacheGet<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.data as T;
}

export function cacheSet<T>(key: string, data: T, ttlMs: number): void {
  store.set(key, { data, expiresAt: Date.now() + ttlMs });
}

/**
 * Belirtilen siteId ile başlayan tüm cache girdilerini siler.
 * Mutasyon (install, update, delete) sonrası çağrılır.
 */
export function cacheInvalidateSite(siteId: string): void {
  for (const key of store.keys()) {
    if (key.startsWith(`${siteId}:`)) {
      store.delete(key);
    }
  }
}
