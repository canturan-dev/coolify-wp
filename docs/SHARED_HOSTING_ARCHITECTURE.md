# CoolWP Panel — Paylaşımlı Hosting (OpenLiteSpeed) Mimari Kararları

> Bu doküman, bir AI agent oturumunda alınan mimari kararların kaydıdır.
> Gelecekte farklı bir AI agent/geliştirici bu projeye baktığında neden
> bu yönde gidildiğini anlaması için tutulmuştur.

## 1. Bağlam

CoolWP Panel, Coolify üzerinde WordPress sitelerini yöneten bir Next.js
panelidir. Başlangıçta her WordPress sitesi Coolify'da **ayrı bir
container/servis** olarak provision ediliyordu (Coolify API ile
`docker-compose` servis oluşturma + SSH ile `docker exec` yönetimi).

Kullanıcı, siteler arttıkça (şu an 9 canlı site) bu modelin container
sayısını şişirdiğini ve yönetimi zorlaştırdığını belirtti. Talep:
**Plesk benzeri, tek bir yerde tüm WordPress sitelerini barındıran bir
"mini shared hosting" katmanı.**

## 2. Güvenlik İncelemesi (oturumun ilk bölümü)

Üretim PostgreSQL'i (`49.12.45.198:5448`) salt-okunur incelendi. Bulgular:

- **KRİTİK — Google Drive yedekleri herkese açık paylaşılıyor**
  (`src/lib/google-drive.ts`, `role: "reader", type: "anyone"`).
  Henüz düzeltilmedi (kullanıcı önceliği mimari işine verdi).
- **KRİTİK — Yedek dosyaları sessizce siliniyor.** `backup-engine.ts`'te
  `finally` bloğu `tempDir`'i her durumda siliyor; Drive'a yüklenmeyen/
  yüklenemeyen yedeklerin local kopyası da kalmıyor. Üretimde son
  yedeklerin **hepsi `invalid_grant` (OAuth token süresi dolmuş) hatasıyla
  failed** durumda — yani şu an gerçek bir geri yüklenebilir yedek YOK.
  **Henüz düzeltilmedi.**
- Diğer bulgular: RBAC yok (her kullanıcı her şeyi yapabiliyor), hassas
  bilgiler (SSH/MySQL/Coolify token) DB'de düz metin saklanıyor, audit
  log yok. Kullanıcı önceliği mimari işine verdiğinden bunlar bekliyor.

**ÖNEMLİ: Bu güvenlik bulguları henüz çözülmedi, bir sonraki oturumda
ele alınmalı.**

## 3. Mimari Karar: Paylaşımlı Hosting Container

### Seçenekler değerlendirildi:
- Nginx + PHP-FPM (2 container) → **reddedildi**: `.htaccess` desteği yok,
  2 container yönetimi gerekiyor.
- **OpenLiteSpeed (OLS) → SEÇİLDİ.** Sebepler:
  - `.htaccess` (Apache uyumlu) çalışır
  - Kendi PHP işlemcisi (lsphp/LSAPI) dahil → **tek container**
  - Native LiteSpeed Cache (LSCache) — WP'ye özel hızlı önbellek
  - Resmi Docker imajında hazır otomasyon script'i: `/usr/local/bin/domain.sh
    --add {domain}` → vhost + docroot (`/var/www/vhosts/{domain}/html`)
    otomatik oluşturur, listener mapping + restart dahil.

### Deployment şekli: Hazır `docker-compose.yml`, Coolify API ile DEĞİL
Kullanıcı, panelin kendisinin Coolify'da yeni servis/proje oluşturmasını
DEĞİL, **tek bir docker-compose dosyasını Coolify'a "Docker Compose"
kaynağı olarak elle import edip deploy etmeyi** tercih etti. Ayrıca:

> "herşey tek yerde olsun: mysql + redis + wordpress siteleri + panel +
> phpmyadmin"

Yani all-in-one compose şu servisleri içerecek:
- `app` — CoolWP Panel'in kendisi (mevcut `Dockerfile`'dan build)
- `db` — panelin kendi Postgres'i
- `mysql` — WP siteleri için shared MySQL (mevcut `SHARED_MYSQL_*` mantığıyla)
- `redis` — shared object cache
- `phpmyadmin` — mysql'e bağlı GUI
- `openlitespeed` — TÜM WordPress sitelerinin çalıştığı tek container

SSL/domain routing: Coolify'ın kendi Traefik'i, her domain için
`openlitespeed` servisine ayrı bir router label'ı ile yönlendirilecek
(otomatik Let's Encrypt). OLS container'ı sadece HTTP (80) dinler.

### Kod değişiklikleri (bu oturumda yapıldı)
- `src/lib/db/schema.ts`: `wpSite.hostingMode` ("coolify" | "shared"),
  `wpSite.legacyCoolifyServiceId`, `wpSite.phpPoolName` (kullanılmıyor,
  ileride kaldırılabilir), `migrationJob.kind` ("plesk" | "shared_migrate")
  eklendi. **Henüz `drizzle-kit push/migrate` ÇALIŞTIRILMADI.**
- `src/lib/wp-cli.ts`: `runWpCliOnContainer(ssh, container, wpPath, args)`
  eklendi (genel amaçlı, container/path parametrik). `runWpCli` (eski API)
  korunuyor, geriye dönük uyumlu.
- `src/lib/shared-hosting.ts` (YENİ dosya): OLS tabanlı paylaşımlı hosting
  mantığının tamamı — `connectHostingStack`, `addDomainRouting` /
  `removeDomainRouting` (Traefik label patch), `provisionFreshSiteInSharedStack`
  (yeni site), `migrateSiteToSharedStack` (mevcut coolify-mode siteyi
  export/import ile taşıma — eski servis SİLİNMİYOR, sadece durduruluyor,
  geri alınabilir), `removeSiteFromSharedStack`.
- `src/lib/coolify.ts`: `decodeComposeRaw`/`encodeComposeRaw` export edildi
  (artık shared-hosting.ts tarafından da kullanılıyor).
- `src/app/api/sites/[id]/migrate-to-shared/route.ts` (YENİ): mevcut bir
  siteyi paylaşımlı container'a taşıma job'ı tetikler (migrationJob
  tablosuna `kind: "shared_migrate"` kaydı).
- `src/app/api/hosting-stack/route.ts` (YENİ): stack durumu (GET).

## 4. YAPILMADI / Sıradaki Adımlar (önemli — eksik bırakılanlar)

1. **`docker-compose.allinone.yml`** dosyası HENÜZ OLUŞTURULMADI (app + db +
   mysql + redis + phpmyadmin + openlitespeed). Bu, kullanıcının "tak kur"
   diyerek beklediği ana teslimat — bir sonraki adım bu olmalı.
2. `src/app/api/sites/route.ts` (POST) henüz `hostingMode: "shared"` için
   `provisionFreshSiteInSharedStack` çağrısı yapacak şekilde GÜNCELLENMEDİ.
3. Mevcut tüm site-yönetimi route'ları (`cache`, `plugins`, `themes`,
   `updates`, `maintenance`, `info`) hâlâ `runWpCli(site.coolifyServiceId, ...)`
   kullanıyor — bu, "coolify" modundaki siteler için doğru çalışır ama
   "shared" moddaki siteler için ÇALIŞMAZ (OLS container'ı farklı path/
   container mantığı kullanıyor). Bunların `runWpCliForSite(site, args)`
   gibi hostingMode-aware bir helper'a geçirilmesi gerekiyor — henüz
   yapılmadı. Etkilenen dosyalar: `cache/route.ts`, `plugins/route.ts`,
   `themes/route.ts`, `updates/route.ts`, `maintenance/route.ts`,
   `info/route.ts`, `cache/clear-all/route.ts`, `cache/update-redis-host/route.ts`.
4. Frontend: Siteler sayfasında hosting modu göstergesi, "Paylaşımlı
   Container'a Taşı" aksiyonu, yeni site oluşturma formunda mod seçimi —
   HENÜZ YOK.
5. `drizzle-kit generate` + migrate henüz çalıştırılmadı (yeni kolonlar DB'de yok).
6. phpMyAdmin için Traefik domain routing (Ayarlar sayfasında alan) henüz yok.
7. Test edilmedi (testing_agent_v3 henüz çağrılmadı bu özellik için).

## 5. Önemli Notlar / Riskler

- Kullanıcı bu özelliği **production'dan ayrı, yeni bir Coolify projesinde
  test edecek**. Mevcut 9 canlı site şu an hiçbir şekilde otomatik
  etkilenmiyor — taşıma sadece kullanıcının açıkça tetiklediği
  `/api/sites/[id]/migrate-to-shared` çağrısıyla olur.
- `migrateSiteToSharedStack` akışı, eski siteyi taşırken DB+dosya
  export/import yapar; bu export dosyaları işlem sırasında geçici bir
  yedek görevi de görür (ama otomatik saklanmaz, `tempDir` işlem sonunda
  silinir — kalıcı yedek DEĞİLDİR).
- Coolify API token'ının yetki kapsamı (global/proje bazlı) kullanıcı
  tarafında ayarlanan bir şey; kod sadece kendi oluşturduğu/kayıtlı
  kaynaklara dokunur, başka projeleri taramaz.
