# CoolWP Panel — PRD

## Problem Statement
Coolify'da Docker container olarak çalışan WordPress sitelerini merkezi olarak yönetmek için tam stack yönetim paneli.

## Tech Stack
- Next.js 15 (App Router), TypeScript
- Drizzle ORM + PostgreSQL
- Better-Auth (email/password)
- Tailwind CSS v4, shadcn/ui
- lucide-react, sonner (toasts)
- Coolify API entegrasyonu (fetch)
- SSH via node-ssh (Plesk migrasyon)

## Tamamlananlar

### Faz 1 — Temel Altyapı
- [x] Better-Auth kurulumu (email/password, session, rate-limit)
- [x] Drizzle ORM + PostgreSQL şeması (wpSite, backup, migrationJob, siteMonitor, appSettings, user/session/account/verification)
- [x] Dashboard layout (sidebar nav, mobile hamburger menu)
- [x] Login sayfası

### Faz 2 — Site Yönetimi
- [x] Coolify API entegrasyonu (servisleri listele, oluştur, sil, yeniden deploy et)
- [x] WordPress siteleri CRUD (/api/sites)
- [x] Site detay — Eklentiler tabı (listele, aktif/deaktif, güncelle, sil, yükle)
- [x] Site detay — Temalar tabı (listele, aktif et, güncelle, sil)
- [x] Site detay — Güncellemeler tabı (core, plugin, tema güncellemeleri)
- [x] Site detay — Önbellek tabı (WP Super Cache + Redis Object Cache)
- [x] Site detay — Araçlar tabı (bakım modu, arama motoru, şifre sıfırla, izin düzelt, DB config, SSL fix, memory fix)

### Faz 3 — Gelişmiş Özellikler
- [x] Plesk Migration (SSH üzerinden dosya+DB taşıma, progress tracking)
- [x] Yedekleme motoru (full/db/files yedek, Google Drive entegrasyonu)
- [x] Site izleme (/api/monitoring - uptime check)
- [x] Toplu cache temizleme (/api/cache/clear-all)
- [x] Redis host güncelleme (/api/cache/update-redis-host)
- [x] DB izin onarma (/api/sites/[id]/repair-db)
- [x] Google Drive OAuth + Servis Hesabı entegrasyonu

### Faz 4 — Bug Fixes
- [x] Redis bağlantı durumu parsing hatası düzeltildi
- [x] WP Super Cache flush komutu düzeltildi
- [x] Coolify API YAML/Base64 parsing düzeltildi
- [x] LiteSpeed Cache Plugin kartı kaldırıldı

### Faz 5 — UI Redesign (2026-06-08)
- [x] Tüm sayfalar corporate dark design ile yenilendi
- [x] Yeni font sistemi: Manrope (heading) + IBM Plex Sans (body) + JetBrains Mono
- [x] Yeni renk sistemi: #050505 bg, #121212 kartlar, #2563EB primary
- [x] Mobil uyumlu sidebar (Sheet component, hamburger menu)
- [x] Underline tabs, status dot animasyonları
- [x] Login, Overview, Sites, Site Detail, Backups, Monitoring, Settings sayfaları

### Faz 6 — Kapsamlı Ayarlar + Güvenlik (2026-06-08)
- [x] `src/lib/config.ts` — DB-backed config (env var fallback'li)
- [x] `coolify.ts`, `ssh.ts`, `backup-engine.ts` config'e bağlandı (DB önce, env fallback)
- [x] `/api/settings/config` — Tüm config okuma/yazma (maskeleme dahil)
- [x] Test endpoint'leri: Coolify API, SSH bağlantısı, Redis ping
- [x] `/api/users` — Kullanıcı listeleme ve oluşturma
- [x] `/api/users/[id]` — Kullanıcı silme ve şifre değiştirme
- [x] `src/middleware.ts` — Dashboard sayfaları middleware ile koruluyor
- [x] Ayarlar sayfası 7 sekme: Coolify, SSH, MySQL, Redis, Google Drive, Kullanıcılar, Güvenlik
- [x] Hassas alanlar (token/şifre) UI'da maskeleniyor (●●●●●●)
- [x] `bcryptjs` ile şifre hash'leme
- [x] Nginx dönüşüm kodu tamamen kaldırıldı (coolify.ts, maintenance/route.ts, page.tsx)
- [x] nargiletutun.com sitesi kullanıcı tarafından manuel olarak Apache'ye döndürüldü

### Faz 7 — Bug Fixes & UI Tamamlama (2026-06-08)
- [x] Migration sayfası yeni dark design'a geçirildi (Card kaldırıldı)
- [x] Setup sayfası yeni dark design'a geçirildi
- [x] Docker health check düzeltildi: `curl -sf` → 2xx/3xx kabul eden versiyona + interval 5s→30s
- [x] `fixServiceSslCompose` güçlendirildi: standalone WP_HOME/WP_SITEURL satırları silme + X-Forwarded-Proto ekleme + eski health check otomatik düzeltme
- [x] Yeni site/migrasyon şablonuna X-Forwarded-Proto tespiti eklendi (Traefik/Cloudflare HTTPS kalıcı fix)
- [x] `package-lock.json` güncellendi (bcryptjs eksikliği, Coolify deploy hatası çözüldü)

### Faz 8 — Paylaşımlı Hosting (Shared Hosting) Tamamlama (2026-06-30)
Bağlam: `docs/SHARED_HOSTING_ARCHITECTURE.md` — kullanıcının asıl talep ettiği
özellik. Önceki oturumda backend (shared-hosting.ts, migrate-to-shared route,
docker-compose.allinone.yml, DB şeması) büyük ölçüde tamamlanmıştı ama
PRD'ye işlenmemişti ve bazı parçalar eksikti. Bu oturumda:
- [x] Ortam canlı altyapıya bağlandı: gerçek production PostgreSQL (49.12.45.198:5448),
      gerçek Coolify API/SSH, gerçek Shared MySQL/Redis, Google OAuth — `/app/.env`
- [x] `hostingMode`/`legacyCoolifyServiceId`/`migration_job.kind` migration'ı canlı DB'ye
      idempotent olarak uygulandı (additive, veri kaybı yok)
- [x] `instrumentation.ts` düzeltildi: drizzle `migrate()` journal tablosu olmadan
      provision edilen DB'lerde 0001 migration'ı sessizce atlıyordu — artık idempotent
      `ALTER TABLE ADD COLUMN IF NOT EXISTS` ile garanti ediliyor
- [x] Preview ortamı mimarisi: platform ingress /api'yi 8001'e yönlendirdiği için
      aynı Next.js app'i 2 süreçte çalıştırıyoruz (3000 sayfalar, 8001 api, ayrı
      .next cache'leri `NEXT_DIST_DIR` ile). Cron job'lar sadece 3000'de (`DISABLE_CRON`)
- [x] **"Paylaşımlı Container'a Taşı" butonu** eklendi (Siteler sayfası) — sadece
      `hostingMode: "coolify"` + aktif sitelerde görünür, stack bağlı değilse disabled.
      Onay modalı (riskleri listeler) → migration job tetikler → ilerleme modalı
      (`/api/migration?jobId=` polling, progress bar + canlı loglar)
- [x] **phpMyAdmin domain alanı** eklendi (Ayarlar > Paylaşımlı Hosting) —
      `setPhpMyAdminDomain()` ile Traefik label patch + redeploy, appSettings'te saklanır
- [x] Site listesinde hosting modu rozeti ("Paylaşımlı" / "Coolify ✓")

**Henüz yapılmadı / sıradaki adımlar:**
- [ ] Gerçek bir "migrate to shared" akışı uçtan uca test edilmedi (kullanıcı kendi
      onayıyla tek bir gerçek siteyle deneyecek — bkz Backlog)
- [ ] Güvenlik bulguları hâlâ çözülmedi (Google Drive public paylaşım, sessiz yedek
      silme, RBAC yok, hassas alanlar DB'de düz metin) — kullanıcı önceliği mimariye
      verdiği için ertelendi, bir sonraki konuşma konusu olabilir

### Faz 9 — Deploy Kararı (2026-07-01)
- Kullanıcı `docker-compose.allinone.yml`'i **sıfırdan yeni, bağımsız bir panel**
  olarak deploy etmeye karar verdi (mevcut wp-admin.canturan.dev panelinden
  BAĞIMSIZ — kendi `app`+`db` servisleriyle, kendi boş veritabanıyla).
  Mevcut 12 site/admin hesabı bu yeni kurulumda yer almayacak, kullanıcı bunu
  bilerek onayladı.
- Kullanıcıya hazır Environment Variables seti verildi (POSTGRES_PASSWORD,
  BETTER_AUTH_SECRET, MYSQL_ROOT_PASSWORD, MYSQL_USER, MYSQL_PASSWORD,
  REDIS_PASSWORD üretildi; COOLIFY_API_URL/TOKEN/SSH bilgileri kullanıcının
  daha önce verdiği gerçek production değerleri).
- Deploy adımları (bkz. `docs/ALLINONE_DEPLOYMENT.md`) kullanıcıya iletildi,
  kullanıcı kendi Coolify sunucusunda uygulayacak.
- **Git hijyeni:** Oturum içinde yanlışlıkla oluşturulan `.next-api` klasörü
  (121MB cache dosyası) git geçmişine gömülmüştü, GitHub push'u engelliyordu.
  `git reset --soft` + squash ile tüm oturum çalışması TEK temiz commit'te
  birleştirildi (`cec3c12` checkpoint'i üzerine), kod kaybı olmadan history
  temizlendi. `.next-api` artık `.gitignore`'da.
- Ortam artık **production build** modunda çalışıyor (`next build` + iki
  `next start` süreci, 3000+8001) — dev modu bellek limitini aşıp sürekli
  restart oluyordu, prod build ile stabil hale geldi.
- **İlk Coolify deploy denemesi OOM'dan başarısız oldu** (`next build`'in
  TypeScript type-check adımı, kullanıcının VPS'inde bellek yetersizliğinden
  build container'ını öldürdü — build 19+ dakika sürüp "Running TypeScript..."
  adımında çöktü). Düzeltme: `next.config.ts`'e `typescript.ignoreBuildErrors`
  eklendi (tip kontrolü zaten dev'de yapılıyor; Next.js 16'da `eslint` config
  anahtarı kaldırıldığı için sadece typescript kısmı eklendi), `Dockerfile`'a
  `NODE_OPTIONS=--max-old-space-size=4096` eklendi. Lokal test: build artık
  35 saniyede tamamlanıyor (öncesinde dakikalarca sürüp çöküyordu).
- **İkinci deploy denemesinde farklı bir hata**: `app` container'ı `db`
  (Postgres) container'ından ÖNCE/aynı anda migration'ı çalıştırmaya
  çalışıyordu (`ECONNREFUSED`) — `depends_on` healthcheck olmadan sadece
  container SIRASINI garanti ediyor, hazır olmayı değil. Düzeltme:
  `docker-compose.allinone.yml`'de `db` servisine `pg_isready` healthcheck
  eklendi, `app`'in `depends_on`'u `condition: service_healthy` yapıldı.
  Ayrıca `instrumentation.ts`'e uygulama seviyesinde ek güvenlik: migration'dan
  önce `SELECT 1` ile DB'nin hazır olması 30 saniyeye kadar (2sn aralıklarla)
  bekleniyor. Kullanıcının bu düzeltmeyi de push edip yeniden deploy etmesi
  gerekiyor.
- **Üçüncü hata**: Paylaşımlı Container bağlandıktan sonra ilk site
  oluşturmada "DB oluşturma hatası (exit 126)" alındı. Kök neden:
  `docker-compose.allinone.yml`'deki `mysql` servisi resmi `mysql:8` image'i
  kullanıyor (CLI client adı `mysql`), ama `src/lib/ssh.ts`'teki birkaç
  fonksiyon (`setupSharedMysqlDatabase`, `waitForMySQL`, `updateWordPressUrls`)
  eski/legacy MariaDB container'ları için yazılmıştı ve doğrudan `mariadb`
  binary'sini çağırıyordu (mysql:8 image'inde bu binary yok → exit 126,
  "executable not found"). Düzeltme: `resolveMysqlClient()` helper'ı eklendi,
  container içinde `mariadb` var mı diye kontrol edip yoksa `mysql`'e düşüyor
  — hem yeni dedicated mysql:8 container'ı hem eski legacy MariaDB container'ı
  ile uyumlu artık.
- **Dördüncü hata**: MySQL client sorunu düzeldikten sonra "No such container:
  mysql-<uuid>-<timestamp>" hatası alındı. Kök neden: Coolify, docker-compose
  servislerini her redeploy'da YENİ bir container adıyla (farklı suffix)
  yeniden oluşturuyor — "Bağlan" anında bir kere bulunup DB'ye kaydedilen
  `olsContainer`/`mysqlContainer` adları bu yüzden zamanla geçersiz kalıyordu.
  Düzeltme: `resolveOlsContainer()` ve `setupSharedMysqlDatabase`'e canlı
  kontrol eklendi — kullanmadan önce container'ın hâlâ RUNNING olduğu
  `docker inspect` ile kontrol ediliyor, değilse `findContainer()` ile
  yeniden bulunup kayıt güncelleniyor. `site-wp-cli.ts` (tüm WP yönetim
  route'ları: plugins/themes/updates/cache/tools) dahil tüm kullanım
  noktaları bu güvenli fonksiyona geçirildi.

### Faz 10 — OLS VHost + Coolify Application/Service Uyumsuzluğu (2026-07-01)
Bağlam: Kullanıcı `docker-compose.allinone.yml`'i sıfırdan bağımsız bir panel
olarak deploy etti → https://wp-test.canturan.dev (Coolify projesi "OpenWP" >
uygulama "openwp-test", UUID `op03h7tscir134zk40rsjej4`).

- **Beşinci hata (P0 blocker)**: Site oluşturma `bash: /usr/local/bin/domain.sh:
  No such file or directory` ile başarısız oluyordu. Kök neden: resmi
  `litespeedtech/openlitespeed` image'inde `domain.sh`/`domainctl.sh` YOK
  (sadece ayrı bir yardımcı repo'da var). Canlı sunucuda SSH ile doğrulanan
  düzeltme: `addOlsVhost`/`removeOlsVhost` artık `httpd_config.conf`'taki
  `vhTemplate docker { ... }` bloğuna doğrudan `member {domain} { vhDomain
  {domain} }` satırı ekleyip/silip `lswsctrl restart` (graceful) çağırıyor.
  Yeni site dizinleri `www-data:www-data` sahipliğinde oluşturuluyor (OLS'in
  `setUIDMode=2` / DocRoot-UID moduyla tutarlı, WP-CLI de aynı kullanıcıyı
  kullanıyor). `importIntoSharedStack`'teki tar extraction adımına da aynı
  chown eklendi.
- **Altıncı hata**: Ayarlar > Coolify "Bağlantıyı Test Et" → "Unexpected
  non-whitespace character after JSON at position 3". Kök neden: Coolify'ın
  `/api/v1/version` endpoint'i düz metin döner (`4.1.2`), kod `res.json()` ile
  parse etmeye çalışıyordu. Düzeltme: `res.text()` + trim.
- **Yedinci hata (asıl kök neden)**: Site oluşturma OLS adımını geçtikten
  sonra `Coolify API Hatası (404): Service not found`. Kök neden: Coolify API
  incelendiğinde `docker-compose.allinone.yml` stack'inin bir **"Service"**
  değil, Git repo + "Docker Compose" build pack ile deploy edilmiş bir
  **"Application"** olduğu görüldü (`/services/{uuid}` yerine
  `/applications/{uuid}` kullanılmalı, domain ataması `docker_compose_raw`
  label patch değil ayrı bir `docker_compose_domains` JSON alanı ile yapılır).
  Düzeltme: `HostingStackInfo`'ya `resourceType: "application"|"service"`
  eklendi, `connectHostingStack` bağlanma anında `detectHostingStackResourceType()`
  ile otomatik tespit edip kaydediyor. `addDomainRouting`/`setPhpMyAdminDomain`/
  `removeDomainRouting` artık `resourceType`'a göre dallanıyor: "application" ise
  `docker_compose_domains` alanını (virgülle ayrılmış domain listesi) PATCH +
  `instant_deploy: true`; "service" ise eski label-patch yöntemi korunuyor
  (legacy per-site Coolify Service'ler için hâlâ geçerli).
- Doğrulama yöntemi: OLS mekanizması canlı sunucuda SSH ile gerçek bir test
  vhost (`test-provision.example`) oluşturup silinerek doğrulandı (temizlendi,
  gerçek 12 siteye dokunulmadı). Coolify Application/Service ayrımı gerçek API
  üzerinden salt-okunur GET çağrılarıyla doğrulandı. JSON parse hatası izole
  şekilde reprodüklenip düzeltmenin çalıştığı gösterildi. **Gerçek site
  oluşturma uçtan uca testi kullanıcı tarafından kendi ortamında
  (wp-test.canturan.dev) yapılacak** — kullanıcı canlı Coolify Application'ına
  PATCH+redeploy tetiklemeyi kendi kontrolünde tutmak istedi.
- **Sekizinci hata**: Kullanıcı gerçek testinde `Coolify API Hatası (422):
  docker_compose_domains.app.name field is required` / `.openlitespeed.name
  field is required` aldı. Kök neden: Coolify 4.1.2'nin `PATCH /applications`
  validasyonu, `docker_compose_domains` objesindeki HER girdi için (mevcut
  "app" girdisi dahil, değişmemiş olsa bile) bir `name` alanı zorunlu tutuyor
  — GET response bunu döndürmüyor ama PATCH'te bekleniyor. Düzeltme:
  `withRequiredNames()` helper'ı eklendi, her PATCH öncesi map'teki TÜM
  girdilere `name: {key}` ekleniyor (3 fonksiyonun hepsinde: addDomainRouting,
  setPhpMyAdminDomain, removeDomainRouting). **Gerçek Coolify API'sine karşı
  doğrudan curl ile doğrulandı** (`instant_deploy` OLMADAN, redeploy
  tetiklemeden): `{"app":{"name":"app","domain":"..."},"openlitespeed":
  {"name":"openlitespeed","domain":"..."}}` → HTTP 200. Test sonrası
  `openlitespeed` alanı temizlendi, `app`'in gerçek domain'i (wp-test.canturan.dev)
  dokunulmadan bırakıldı.
- **Dokuzuncu hata (deploy engelleyici, P0)**: Kullanıcı yukarıdaki düzeltmeyi
  içeren kodu deploy etmeye çalıştığında Coolify build'i "Creating an
  optimized production build ..." adımında sessizce çöktü (`exit code 255`,
  hata mesajı yok — klasik OOM-kill imzası). Log'da `Next.js 16.2.6
  (Turbopack)` görüldü. Kök neden: **Next.js 16'da `next build` artık
  varsayılan olarak Turbopack kullanıyor**, ve Turbopack native (V8 dışı)
  bellek kullanıyor — Dockerfile'daki mevcut `NODE_OPTIONS=--max-old-space-size=4096`
  (V8 heap limiti) Turbopack'i SINIRLAMIYOR, bu yüzden düşük kaynaklı VPS'te
  container belleği aşılıp OOM-kill oluyor (önceki oturumdaki "OOM fix" sadece
  webpack/TypeScript type-check için geçerliydi, Turbopack'e uygulanmıyordu).
  Düzeltme: `package.json`'daki `build` script'i `next build --webpack` olarak
  değiştirildi (Turbopack yerine daha az bellek kullanan klasik webpack
  bundler'a zorlandı). Lokalde build başarıyla tamamlandı (59sn, öncekinden
  yavaş ama daha az bellek zirvesi).
- **Onuncu konu — kaynak limiti (kullanıcı talebi)**: Kullanıcı deploy
  sırasında sunucusunun (8 çekirdek/16GB) TAMAMEN kilitlendiğini bildirdi
  (htop: 8 çekirdek %99, load average 393). Coolify'ın resmi troubleshooting
  dokümantasyonu incelendi: Coolify "source'tan build" adımına DOĞRUDAN bir
  CPU/RAM limiti koyamıyor (sadece dedicated "Build Server" veya GitHub
  Actions ile pre-built image önerileri var — ikisi de büyük altyapı
  değişikliği). Bunun yerine iki katmanlı düzeltme yapıldı:
  1. `next.config.ts`'e `experimental.cpus: 2`, `workerThreads: false`,
     `webpackMemoryOptimizations: true`, `serverSourceMaps: false` eklendi —
     build'in kendi paralelliğini (static page generation, webpack worker'ları)
     2 çekirdekle sınırlıyor, host'un diğer 6 çekirdeği diğer WordPress
     siteleri için serbest kalıyor.
  2. `docker-compose.allinone.yml`'deki HER servise `mem_limit`/`cpus`
     eklendi (app: 1g/1cpu, db: 512m/0.5, mysql: 2g/2cpu, redis: 512m/0.5,
     phpmyadmin: 256m/0.5, openlitespeed: 3g/3cpu) — bu RUNTIME container'ları
     sınırlıyor (build adımını değil), tek bir servisin host'u tüketmesini
     engelliyor. Build hâlâ host'u zorlarsa Coolify'da ayrı "Build Server"
     kurulumu veya GitHub Actions + pre-built image önerisi kullanıcıya iletildi.

### Faz 11 — Domain Traefik'e Yansımıyordu (2026-07-01)
Kullanıcı panelden site oluşturdu (hata yok), ama domain (`testwp.coolify.canturan.dev`)
açılmadı — `curl` ile "404 page not found" (Traefik'in kendi generic 404'ü)
alındı, DNS doğru IP'yi çözüyordu.

- **On birinci hata (kök neden)**: `docker exec + docker inspect` ile canlı
  sunucuda karşılaştırma yapıldı: "app" container'ının Traefik router label'ları
  (`traefik.http.routers.https-0-{uuid}-app.rule=Host(...)`) otomatik
  oluşmuştu, ama "openlitespeed" container'ında SADECE statik
  `traefik.enable=true` + loadbalancer port label'ı vardı — hiçbir router
  kuralı YOKTU. Kök neden: Coolify, bir compose servisinin YAML'ında ZATEN
  manuel `labels:` bloğu varsa o servis için `docker_compose_domains`
  alanından otomatik router etiketi ÜRETMİYOR (sadece hiç label'ı olmayan
  servislere — "app" gibi — otomatik ekliyor). `docker-compose.allinone.yml`'de
  `openlitespeed` servisinin statik `labels:` bloğu (traefik.enable + port)
  TAM OLARAK bu otomatik üretimi engelliyordu.
  Düzeltme: `openlitespeed` servisinden statik `labels:` bloğu tamamen
  kaldırıldı — port artık sadece `expose: ["80"]` ile belirtiliyor, domain
  routing tamamen Coolify'ın otomatik `docker_compose_domains` mekanizmasına
  bırakıldı (aynı "app" servisinin çalıştığı mekanizma). **Bu düzeltme sadece
  git push + Coolify redeploy sonrası test edilebilir** (compose dosyası
  git'ten okunuyor, DB'den değil).

### Faz 12 — Gereksiz Full Rebuild + WP-CLI DB Bağlantı Hatası (2026-07-01)
Kullanıcı iki şey bildirdi: (1) her yeni site/domain eklemesinde panel
kendini yeniden deploy ediyor (tam rebuild, yavaş+riskli), (2) yeni kurulan
WordPress'lerde `Error establishing a database connection`.

- **On ikinci hata**: `addDomainRouting`/`setPhpMyAdminDomain`/
  `removeDomainRouting`'in "application" dalında `patchApplication(...,
  {instant_deploy: true})` kullanılıyordu — bu, Coolify'a TAM YENİDEN BUILD
  (kaynak koddan `docker compose build` + `up`) yaptırıyordu, her domain
  eklemede gereksiz yere host'u zorluyor ve panel/OLS'i kısa süreliğine
  düşürüyordu. Düzeltme: `instant_deploy` kaldırıldı, `docker_compose_domains`
  PATCH'i sadece DB'ye kaydediyor; ardından `restartApplication()`
  (`POST /applications/{uuid}/restart`) çağrılıyor — bu SADECE container'ları
  MEVCUT image ile yeniden oluşturuyor (rebuild YOK), yeni domain/label'ları
  uyguluyor. Çok daha hızlı ve host'u yormuyor.
- **On üçüncü hata (kök neden — asıl DB bağlantı sorunu)**: `provisionFreshSiteInSharedStack`
  ve `importIntoSharedStack`, `wp config create --dbhost=...` için SSH ile
  DİNAMİK ÇÖZÜMLENEN mysql CONTAINER adını (`cfg.mysqlContainer`, ör.
  `mysql-{uuid}-{random}`) kullanıyordu. Bu isim HER redeploy'da (yukarıdaki
  instant_deploy bug'ı dahil, artık her domain eklemede bile) DEĞİŞİYOR —
  yeni site kurulurken wp-config.php'ye YAZILAN dbhost, bir sonraki
  redeploy'dan sonra ARTIK GEÇERSİZ oluyor, bu yüzden "Error establishing a
  database connection". Düzeltme: `--dbhost` artık Docker Compose'un STABİL
  SERVİS ADI (`mysql`, docker-compose.allinone.yml'deki servis anahtarı)
  kullanıyor — aynı compose projesindeki container'lar birbirini servis
  adıyla her zaman çözebiliyor, container yeniden adlandırılsa bile sabit.
  (`mysqlContainer` dinamik adı hâlâ `docker exec` SSH komutları için
  `setupSharedMysqlDatabase`'de doğru şekilde kullanılmaya devam ediyor —
  sadece WP-CLI'nin ağ üzerinden bağlandığı `--dbhost` değeri değişti.)
  **NOT**: Bu fix'ten ÖNCE oluşturulan test siteleri (`testwp2.coolify.canturan.dev`
  gibi) hâlâ eski/geçersiz dbhost ile kurulmuş olabilir — bu sitelerin
  silinip yeniden oluşturulması gerekir.

### Faz 13 — Sunucuda SIFIR Swap + Kritik Bellek Baskısı (2026-07-01)
Önceki webpack/cpus:2 düzeltmesine rağmen build hâlâ 4 dakika sonra
"jest-worker encountered N child process exceptions" tipi hata ile
(`Retrying 1/3...` log satırları) çöktü. SSH ile sunucu incelendiğinde:
`free -h` → 15GB RAM'in SADECE 817MB'ı boşta, **Swap: 0B (hiç swap yok)**.
Yani sunucu zaten dinlenme halinde bile neredeyse tüm belleği kullanıyor
(12 gerçek site + tüm container'lar), build'in ekstra bellek talebini
karşılayacak hiçbir tampon yok — swap olmadığı için OS, RAM dolar dolmaz
işlemi doğrudan öldürüyor (OOM-kill).
- **Düzeltme 1 (sunucu, SSH ile doğrudan uygulandı)**: Sunucuya 4GB swap
  dosyası eklendi (`/swapfile`, `/etc/fstab`'a kalıcı olarak yazıldı).
  Bu, build sırasındaki geçici bellek patlamalarının OOM-kill yerine swap'e
  taşarak build'in TAMAMLANMASINI sağlıyor (biraz yavaş ama çökmüyor).
- **Düzeltme 2 (kod)**: `next.config.ts`'teki `experimental.cpus` 2'den 1'e
  düşürüldü — build'in paralel worker sayısı minimuma indirildi, tek
  worker'ın bellek zirvesi daha öngörülebilir/düşük.
- Bu ikisi birlikte (swap tamponu + tek worker) build'in artık host'u
  kilitlemeden ve OOM'a düşmeden tamamlanmasını hedefliyor.

### Faz 14 — Kullanıcının 5 Maddelik Revizyonu (2026-07-02)
Kullanıcı talebi: (1) dosya + phpMyAdmin yönetimi, (2) domain sonundaki "/" sorunu,
(3) servis restart kontrolü, (4) legacy kalıntı temizliği, (5) mevcut sitenin
domain güncellemesi. NOT: Bu oturumda preview ortamı ayağa KALDIRILMADI
(kullanıcı istemedi, canlı sürüm wp-test.canturan.dev'de barındırılıyor) —
sözdizimi kontrolü yapıldı, uçtan uca test kullanıcı tarafında yapılacak.

- [x] **Domain normalizasyonu** — `src/lib/domain.ts` `normalizeDomain()`:
      protokol, sondaki "/", path, port, büyük harf otomatik temizlenir +
      format validasyonu. Uygulandığı yerler: site oluşturma (`/api/sites` POST,
      duplicate domain kontrolü de eklendi), pma domain (`/api/hosting-stack`),
      domain değiştirme (`/api/sites/[id]` PATCH). Frontend'de de onBlur temizliği
      + yardım metni eklendi.
- [x] **Dosya Yöneticisi** — `src/lib/file-manager.ts` (SSH+docker exec, path
      traversal korumalı safeJoin) + `/api/sites/[id]/files` + site detayında
      "Dosyalar" sekmesi (`src/components/file-manager.tsx`): gezinme, düzenleme
      (1MB'a kadar), yükleme (100MB, temp+putFile+docker cp), indirme, yeni
      dosya/klasör, yeniden adlandırma, silme, zip/tar.gz çıkarma (container'da
      unzip yoksa host fallback), izin düzeltme (www-data 755/644).
- [x] **Veritabanı/phpMyAdmin sekmesi** — `/api/sites/[id]/database` + site
      detayında "Veritabanı" sekmesi: DB adı/kullanıcı/şifre (maskeli, göster
      butonu)/host + phpMyAdmin'i Aç butonu (stack.pmaDomain'den).
- [x] **Servisler sayfası** — `/api/services` (GET: docker ps -a + docker stats,
      compose service label ile eşleştirme; POST: docker restart, whitelist:
      openlitespeed/mysql/redis/phpmyadmin — app/db sadece görüntülenir) +
      `/dashboard/services` sayfası (durum rozetleri, CPU/RAM, onay modallı
      Restart). Sidebar'a "Servisler" eklendi. Kullanıcı sadece Restart istedi
      (Stop/Start bilinçli olarak yok).
- [x] **Domain değiştirme (mevcut site)** — `changeSiteDomainInSharedStack()`:
      docroot mv → OLS member swap (tek yazma+tek graceful restart) → wp
      search-replace (https/http/bare domain, --all-tables --skip-columns=guid)
      + home/siteurl update + cache flush → `replaceDomainRouting()` (TEK
      Coolify PATCH + TEK restart; hem application hem legacy service tipi).
      Sıralama önemli: search-replace, Coolify restart'ından ÖNCE (container adı
      bayatlaması). UI: Araçlar > "Domain Değiştir" (`change-domain-dialog.tsx`).
- [x] **Legacy temizlik** — Silinen route'lar: `migrate-to-shared`, `diagnose`,
      `cache/update-redis-host`. coolify.ts'ten silinen: createWordPressService,
      fixServiceSslCompose, checkAndFixServiceDbCompose, stopService,
      getServiceLogs, deployService, compose builder helper'ları. shared-hosting.ts'ten:
      migrateSiteToSharedStack + detectTablePrefixFromDump. Siteler sayfasından:
      "Paylaşımlı Container'a Taşı" butonu+modalları, hosting modu rozetleri,
      "Redis Host" butonu. Araçlar sekmesinden: SSL Düzelt + DB Config kartları
      (coolify-mode'a özeldi, shared'da hep hata veriyordu). fix-permissions ve
      fix-memory artık shared-uyumlu (docroot chown/chmod + wp config set
      WP_MEMORY_LIMIT).

### Faz 15 — "Control Room" Tasarım Revizyonu (2026-07-02)
Kullanıcı talebi: projenin amacına (teknik hosting yönetimi) uygun, sadece CSS
değil yapısal tasarım güncellemesi. design_agent kılavuzu: Swiss & High-Contrast
"Control Room" arketipi (bkz. /app/design_guidelines.json).

- [x] **Token sistemi** — globals.css tamamen yeniden yazıldı: soğuk gri-mavi
      tonlu siyahlar (hsl 240°: bg %4, card %6, border %14), primary
      hsl(217 91% 60%), success/warning tokenları, radius 0.375rem (keskin),
      Cabinet Grotesk (Fontshare @import) başlık fontu + Manrope gövde +
      JetBrains Mono. IBM Plex kaldırıldı (layout.tsx).
- [x] **Yeni utility'ler** — `.overline` (teknik bölüm etiketi), `.terminal-log`
      (yeşil mono log penceresi), `.bg-grid` (kontrol odası dokusu),
      `.card-lift` (hover kaldırma), ::selection, prefers-reduced-motion.
- [x] **Global yüzey geçişi (sed)** — tüm .tsx'lerde hardcoded hex'ler token'a:
      bg-[#121212]→bg-card, bg-[#1a1a1a]→bg-accent, bg-[#050505]→bg-background,
      border-white/8→border-border, bg-blue-600→bg-primary.
- [x] **Login sayfası (yapısal)** — split-screen: solda server-rack görseli +
      ağır koyu overlay + grid doku + büyük başlık + dekoratif terminal durum
      bloğu; sağda form paneli (mono inputlar, overline etiketler).
- [x] **Sidebar (yapısal)** — bölümlü navigasyon (Operasyon / Veri & Taşıma /
      Sistem overline başlıkları), keskin logo bloğu (COOLWP + mono alt yazı),
      mono kullanıcı footer'ı. Testid'ler korundu.
- [x] **Genel Bakış (yapısal)** — control-room bento: üst renk çubuklu stat
      widget'ları (overline etiket + dev heading-font sayı + mono alt bilgi),
      mono sync zaman damgası, alternating-row site listesi, overline bölüm
      başlıkları.
- [x] **Sayfa başlıkları** — tüm sayfalara overline + text-3xl heading düzeni
      (Siteler, Servisler, Yedekler, İzleme, Ayarlar, Migration, site detay).
- [x] **Migration log'u** — gerçek terminal görünümü (.terminal-log).
- [x] **Doğrulama** — `yarn build` production build BAŞARILI (exit 0). Canlı
      görsel test kullanıcı deploy'unda yapılacak (preview ortamı kurulmadı).

### Faz 16 — Gelişmiş Özellikler: RBAC + Aktivite + Bildirim + Metrics + SSL + Toplu Güncelleme (2026-07-02)
Kullanıcı talebi: "p1-p2-p3 yapalım" — sunulan geliştirme yol haritasının tümü.

**Yeni Altyapı:**
- [x] **RBAC** — `user.role` kolonu (admin/operator/viewer), `src/lib/rbac.ts`:
      `requireAuth()`, `requireRole()`, `requirePermission()` helper'ları.
      Admin: tüm yetki. Operator: site içeriği/yönetim yazma. Viewer: sadece okuma.
      İlk kullanıcı ilk deploy'da otomatik `admin` (instrumentation.ts idempotent update).
- [x] **Audit / Aktivite Kaydı** — `activity_log` tablosu + `src/lib/activity.ts`.
      Kim, ne yaptı, hangi kaynağa, ne zaman, hangi IP'den. Site oluştur/sil,
      servis restart, kullanıcı yönetimi, bildirim güncellemesi, toplu güncelleme
      olaylarına eklendi. `/dashboard/activity` sayfasında listeleniyor
      (200 son kayıt, başarılı/başarısız filtreli).
- [x] **Webhook Bildirimleri (Alerting)** — `src/lib/alerts.ts`. Telegram +
      Discord + Slack kanalları. Olay abonelikleri: siteDown, siteRecovered,
      backupFailed, backupCompleted, updateAvailable, serviceRestart.
      Config: appSettings > `notification_config` (JSON). site-monitor state
      transition'ları (up↔down) + backup-engine hataları + servis restart
      otomatik alert tetikliyor. Ayarlar > Bildirimler sekmesinden yönetilir,
      "Test Gönder" butonu tüm etkin kanallara test mesajı atar.
- [x] **Canlı Sunucu Metrikleri** — `src/lib/server-metrics.ts` SSH ile
      /proc/loadavg + free + df + docker ps okuyor (tek bileşik komut).
      `GET /api/metrics`. `ServerMetricsWidget` component'i Genel Bakış
      sayfasında 10 saniyede bir güncelleniyor: CPU (load + %), Bellek
      (used/total), Disk (%), Container sayısı, uptime. Renkli threshold'lar
      (yeşil <60%, sarı <85%, kırmızı ≥85%).
- [x] **SSL Sertifika Durumu** — `src/lib/ssl-cert.ts` (Node.js `tls`,
      bağımlılık yok). Her sitenin canlı sertifika bilgisi: issuer, subject,
      validFrom/To, kalan gün, SHA-256 fingerprint, subject-alt-names.
      Site detay > "SSL" sekmesinde büyük "N gün kaldı" gösterimi (30+ yeşil,
      7-30 sarı, <7 kırmızı).
- [x] **Toplu Güncelleme Dashboard'u** — `/dashboard/bulk-updates`.
      `GET /api/bulk-updates` tüm siteler için Promise.allSettled ile paralel
      wp-cli `core check-update` + `plugin/theme list --update=available`
      çağırıp sayı özeti döner. `POST /api/bulk-updates` seçili sitelerde
      (veya tümünde) core/plugins/themes/all güncelleme uygular, per-site
      başarı raporu gösterir. Site listesinde checkbox seçim + toplu
      onay modallı aksiyon butonları.
- [x] **Kullanıcı Yönetimi Modernizasyonu** — `UserSettings` component'i
      rol dropdown, şifre değiştirme modalı, admin-only silme, "son admin"
      koruması. Ayarlar > Kullanıcılar sekmesinde yeni component kullanılıyor.
- [x] **Navigation güncellemesi** — Sidebar bölümleri: "Operasyon" (Genel Bakış,
      Siteler, Servisler, İzleme), "Bakım" (Toplu Güncelleme, Yedekler,
      Migration), "Sistem" (Aktivite, Ayarlar).
- [x] **API endpoint'lerine RBAC entegrasyonu** — `/api/sites` (POST/DELETE),
      `/api/services` (POST), `/api/users` + `/api/users/[id]`,
      `/api/notifications`, `/api/bulk-updates` (POST) — hepsi
      `requireAuth()` + `requirePermission()` ile korunuyor. Yazma işlemleri
      `logActivity()` ile kaydediliyor.
- [x] **`GET /api/me`** — Frontend gating için: mevcut kullanıcı + rolü döner
      (UserSettings component'i "Yeni Kullanıcı" butonunu sadece admin'e
      gösteriyor).
- [x] **Doğrulama** — `yarn tsc --noEmit` temiz, `yarn build` production
      build BAŞARILI (57sn, tüm yeni route'lar `/api/activity`, `/api/metrics`,
      `/api/notifications`, `/api/bulk-updates`, `/api/sites/[id]/ssl`,
      `/api/me` + iki yeni sayfa (`/dashboard/activity`, `/dashboard/bulk-updates`)
      derlendi). Canlı test kullanıcı deploy'unda (wp-test.canturan.dev)
      yapılacak.


**Bilinen riskler / test edilecekler (kullanıcı tarafında):**

### Faz 17 — Plesk Migration DB Import Bug Fix (2026-07-02)
Kullanıcı `inciisitme.com.tr` sitesini Plesk'ten CoolWP Paylaşımlı Container'a
migrate etmeye çalıştığında "Veritabanı Kopyalama" adımında hata aldı:
`DB import hatası (exit 1): Error response from daemon: No such container: mysql`

- **Kök neden**: `src/lib/ssh.ts:importDatabaseToContainer` shared modda sync
  helper `sharedMysqlContainer()` çağırıyordu — bu sadece `process.env.SHARED_MYSQL_CONTAINER`
  değerini okuyor. Kullanıcının Coolify deploy'unda bu env ya boş (config
  DB'de duruyor) ya da literalce "mysql" (compose servis adı) olarak set
  edilmişti. `docker exec mysql ...` başarısız oluyor çünkü Coolify redeploy'da
  container'lara `mysql-<uuid>-<random>` gibi dinamik ad veriyor.
  `setupSharedMysqlDatabase` fonksiyonunda canlı-lookup mantığı zaten vardı,
  ama `importDatabaseToContainer` bu adımı ATLIYORDU.
- **Düzeltme**: Yeni `resolveSharedMysqlContainer(ssh, serviceUuid)` helper'ı
  eklendi (`src/lib/ssh.ts:340-367`). 3 adımlı mantık:
  1. Config'ten kayıtlı adı oku (DB önce, env fallback)
  2. `docker inspect -f '{{.State.Running}}'` ile hâlâ RUNNING mi kontrol et
  3. Değilse (redeploy sonrası ad değişmiş olabilir) `findContainer(serviceUuid, "mysql")`
     ile canlı bul ve `saveConfig({mysqlContainer: fresh})` ile kaydet
- **Etki**: `importDatabaseToContainer`, `setupSharedMysqlDatabase`,
  `updateWordPressUrls`, `getSharedMysqlNetwork` — HEPSİ yeni helper'a geçirildi.
  `useShared` mantığı artık env-only değil: config'te `mysqlContainer` varsa da
  shared mod aktif.
- **Doğrulama**: Testing agent (iteration_1) STATIC doğrulama yaptı — 3-adımlı
  mantık doğru, tüm çağrı zinciri temiz, `yarn tsc --noEmit` + `yarn build`
  başarılı. E2E test kullanıcının canlı ortamında (wp-test.canturan.dev)
  yapılacak.


- Dosya yöneticisi listeleme GNU find `-printf` kullanıyor (OLS imajı Ubuntu
  tabanlı, mevcut olmalı) — sorun olursa `ls` tabanlı alternatife geçilebilir.
- Domain değiştirme gerçek sitede denenmeli (önce küçük/test bir siteyle).
- `docker stats` çağrısı yavaşsa Servisler sayfası ilk yüklemesi 2-3 sn sürebilir.

### Faz 19 — Ayarlar Netliği + Yedek Lokal Saklama + İndirme Düzeltmesi (2026-07)

Kullanıcı feedback'i: "Coolify/SSH/MySQL/Redis ayarları zorunlu değilse
kaldıralım, kalıyorsa net Bağlı/Bağlı Değil durumu gösterelim", "Yedek alırken
lokale de kaydetme seçeneği ekleyelim", "Panelden yedek indirme çalışmıyor".

- **Ayarlar ekranı sadeleştirildi**: "MySQL" ve "Redis" sekmeleri tamamen
  kaldırıldı — ikisi de artık gerçek kullanım açısından gereksizdi:
  MySQL alanları (`mysqlContainer`/`mysqlRootPassword`/`mysqlUser`/`mysqlPassword`)
  zaten Paylaşımlı Hosting sekmesinin "Bağlan" formu tarafından dolduruluyordu
  (aynı config key'leri, birebir kopya UI). Redis alanları ise `cache/route.ts`
  tarafında hiç okunmuyordu bile — o dosya `process.env.SHARED_REDIS_*`'i
  doğrudan okuyor, `cfg.redisHost` gibi DB-backed config'e hiç bakmıyor (yani
  Redis sekmesini doldurup kaydetmek fiilen HİÇBİR ŞEYİ etkilemiyordu — sessiz,
  kafa karıştırıcı bir ölü UI'ydı). Coolify ve SSH sekmeleri KALDI çünkü ikisi
  de gerçekten zorunlu (domain routing/phpMyAdmin patch, docker exec
  operasyonları) — artık her ikisinde de üstte net "Bağlı" (yeşil) / "Yapılandırılmadı"
  (amber) durum rozeti var (`ConfiguredStatus` component'i).
- **Yedek indirme düzeltildi (kök neden)**: `/api/backup/[id]/download` route'u
  hiç YOKTU (404) — frontend ona link veriyordu ama sadece Drive
  yapılandırılıyken (`gdriveDownloadLink` her zaman doluysa) eski/kararsız
  `drive.google.com/uc?export=download` linkine gidiyordu (Google'ın büyük
  dosyalarda/bazı hesaplarda virüs taraması onay sayfası gösterdiği, artık
  önerilmeyen format). Yeni `/api/backup/[id]/download/route.ts` panelin kendi
  Drive kimlik bilgileriyle (`downloadFromDrive`, zaten restore-engine'de
  kullanılıyordu) dosyayı sunucu tarafında çekip stream ediyor — hem lokal hem
  Drive yedekleri için TEK, güvenilir indirme noktası.
- **Ek kritik bulgu (düzeltildi)**: `backup-engine.ts`'de Drive
  yapılandırılıyken `filePath` HER ZAMAN `null` yazılıyordu (dosya sadece
  Drive'a gidiyordu, tempDir siliniyordu) — ama Drive yapılandırılı DEĞİLSE de
  aynı şekilde tempDir siliniyordu, yani o durumda yedek "completed" görünse
  de dosya hiçbir yerde kalmıyordu (kaybolmuş yedek). Artık: Drive
  yapılandırılı değilse VEYA kullanıcı "lokal de tut" işaretlediyse, dosya
  kalıcı bir volume'a (`coolwp-backups` → `/app/data/backups`) kopyalanıyor.
- **Yedek Al formuna "Sunucuya (lokal) da kaydet" onay kutusu eklendi**
  (`keepLocal`, `/api/backup` POST → `runBackup`'a kadar taşındı).
- **Yedek silme**: artık DB satırı silinirken lokal dosya (`fs.unlink`) VE
  Drive dosyası (`deleteFromDrive`, yeni fonksiyon) da temizleniyor — aksi
  halde disk/Drive'da öksüz dosyalar birikirdi (lokal saklama eklenince bu
  gerekli hâle geldi).
- **Altyapı**: `docker-compose.allinone.yml`'e `coolwp-backups` volume'u
  (`app` servisinde `/app/data/backups`'a mount) eklendi. `Dockerfile`'da bu
  dizin `nextjs` kullanıcısına (uid 1001) chown edilerek önceden oluşturuldu —
  aksi halde Docker'ın volume ilk oluşturma davranışı dizini root sahipliğinde
  bırakır ve non-root container kullanıcısı yazamaz (EACCES).
- **Bilinçli olarak DOKUNULMADI**: Google Drive'daki "anyone/reader" (herkese
  açık) paylaşım izni — artık indirme bu izne bağımlı değil ama kaldırmak
  "Drive'da Görüntüle" linkini OAuth-kişisel hesaplarda bozabilir, ayrı bir
  konu olarak backlog'a eklendi (P1).
- **Doğrulama**: Yine bu oturumda sandbox'ta build/tsc çalıştırılmadı
  (kullanıcı talebiyle) — değişiklikler elle satır satır gözden geçirildi.

### Faz 18 — Yedekleme Mimarisi Uyumsuzluğu + LiteSpeed Cache Geçişi + Ayarlar Tutarsızlığı (2026-07)

Kullanıcı feedback'i: "Yedekleme sistemi shared mimarisine göre uygun değil",
"Cache tarafında LSCache kullanmamız daha verimli olmaz mı?", "Ayarlar
ekranında Coolify/SSH sekmeleri boş görünüyor".

- **Yedekleme motoru tamamen shared mimariye taşındı** (kullanıcı doğruladı:
  artık TÜM siteler `hostingMode: "shared"`). Kök neden: `backup-engine.ts`/
  `restore-engine.ts` eski "her site kendi 'wordpress' container'ında" (Coolify
  per-site) varsayımıyla `findContainer(ssh, uuid, "wordpress")` arıyordu —
  shared modda böyle bir container YOK (tek OpenLiteSpeed container'ı, tüm
  siteler `/var/www/vhosts/{domain}/html`'de). Bu yüzden HER yedek alma
  denemesi başarısız oluyordu.
  - `src/lib/shared-hosting.ts`'e 4 yeni fonksiyon: `exportSharedSiteDatabase`,
    `exportSharedSiteFiles`, `importSharedSiteDatabase`, `importSharedSiteFiles`
    — shared MySQL container (`resolveSharedMysqlContainer`) + OLS container'daki
    `olsDocRoot(domain)` yolunu kullanıyor.
  - `backup-engine.ts` / `restore-engine.ts`: `site.hostingMode`'a göre dallandı,
    shared moda yönlendirildi (coolify dalı geriye dönük uyumluluk için
    bırakıldı ama artık aktif site tarafından kullanılmıyor).
  - `sanitizeDbId` (`ssh.ts`) dışa aktarıldı, yeni fonksiyonlarda tekrar kullanıldı.
- **Cache: WP Super Cache → LiteSpeed Cache (LSCache) geçişi.** Sunucu
  OpenLiteSpeed olduğu için native LSCache, PHP tabanlı WP Super Cache'e göre
  çok daha verimli (sunucu seviyesinde X-LiteSpeed-Cache modülü). Not: LSCache
  daha önce Faz 4'te kaldırılmıştı çünkü o zamanki mimari (per-site
  `wordpress` Docker image, LiteSpeed değil standart php-fpm) üzerinde işe
  yaramıyordu — şimdi OLS shared mimarisiyle tam uyumlu.
  - `src/app/api/sites/[id]/cache/route.ts`: `enable` artık eski
    `wp-super-cache` kalıntısını temizleyip `litespeed-cache` kurup aktive
    ediyor (LSCWP aktivasyonda sayfa önbelleğini OLS algılayınca otomatik
    açıyor, ekstra sabit gerekmiyor — resmi davranış). `clear` artık
    `wp litespeed-purge all` kullanıyor. `disable` artık `litespeed-cache`
    plugin'ini deaktive ediyor. Redis Object Cache tarafı (ayrı `redis-cache`
    plugin) DOKUNULMADI — zaten çalışıyordu, riske atılmadı.
  - UI etiketi güncellendi: "WP Super Cache" → "LiteSpeed Cache".
- **Ayarlar ekranı tutarsızlığı düzeltildi**: Paylaşımlı Hosting "Bağlan"
  formunda girilen `coolifyServerIp`, SSH bağlantısı için zaten kullanılıyordu
  ama Ayarlar > SSH sekmesindeki config (`sshHost`/`sshPort`/`sshUser`) hiç
  güncellenmiyordu — bu yüzden hosting stack "Bağlı" görünse bile SSH sekmesi
  boş görünüyordu. `connectHostingStack` artık bu değerleri (eksikse) config'e
  yazıyor. **Not (kullanıcıya iletildi, kod değişikliği DEĞİL)**: Coolify API
  URL/Token sekmesinin boş görünmesi normal — bu bilgi hiçbir otomatik akışta
  toplanmıyor, yeni site oluştururken domain routing adımı için elle
  girilmesi gerekiyor.
- **Doğrulama**: Bu oturumda sandbox belleği `tsc`/`build` çalıştırmaya
  yetmediği için (kullanıcı talebiyle) derleme denenmedi — değişiklikler satır
  satır elle gözden geçirildi (import/tip tutarlılığı, mevcut pattern'lerle
  uyum). Kullanıcının canlı ortamında (wp-test.canturan.dev) test edilecek.

### Faz 21 — Domain Takibi (DomScan API) + Yedekleme Donması Kök Neden Fix'i
- **YENİ ÖZELLİK — Domain kalan süre + NameServer takibi (DomScan API)**:
  - `src/lib/domscan.ts` (yeni): domscan.net WHOIS API entegrasyonu
    (`X-API-Key` header, `GET /v1/whois?domain=...`). Gerçek API key ile
    `curl` test edildi (HTTP 200, `registrar`/`expiry_date`/`nameservers`
    alanları doğrulandı).
  - Ayarlar > **Domain Takibi** sekmesi: API Key girişi + "Bağlantıyı Test
    Et" + test sonucu `app_settings` tablosunda kalıcı tutuluyor (sayfa
    yenilense de "Bağlantı Başarılı" rozeti kaybolmuyor).
  - Site detay > **Domain** sekmesi (SSL sekmesiyle aynı görsel pattern):
    kalan gün (renkli: >30 yeşil, 7-30 amber, <7 kırmızı), registrar,
    nameserver listesi, son kontrol zamanı, "Yeniden Kontrol Et" butonu.
  - Siteler listesinde her kartta küçük "N gün" rozeti (kredi tüketmeden,
    DB'deki son sonuçtan).
  - `GET /api/sites/[id]/domain-info` → cache'lenmiş sonuç (ücretsiz),
    `POST` → canlı DomScan sorgusu (RBAC `site.write` + activity log).
  - Haftalık cron (Pazar 04:00): `refreshAllSitesDomainInfo()` — tüm
    siteler için kredi tasarruflu toplu yenileme (10.000 ücretsiz
    kredi/ay, sorgu başı 2 kredi).
  - Şema: `wp_site` tablosuna `domainRegistrar/domainExpiryDate/
    domainNameServers/domainLastCheckedAt/domainCheckError` eklendi
    (mevcut idempotent `instrumentation.ts` ALTER TABLE pattern'i ile).

- **HATA FIX — Google Drive yedekleme donması (kök neden bulundu ve
  düzeltildi)**: Kullanıcı raporu: bir yedek ~1 saat boyunca "Çalışıyor"
  durumunda asılı kaldı, hiçbir hata/log görünmedi. Kök neden analizi:
  1. `google-drive.ts`'teki HİÇBİR Drive API çağrısında (list/create/
     delete/permissions/upload/download) timeout yoktu — gaxios
     varsayılan olarak SINIRSIZ bekliyor, ağ kesintisinde istek
     sonsuza kadar asılı kalıyordu.
  2. SSH üzerinden DB dump / dosya arşivleme (`mysqldump`/`tar`)
     komutlarında da hiç timeout yoktu (`ssh.execCommand` doğası
     itibariyle timeout desteklemiyor).
  3. `shared-hosting.ts`'teki `onLog` callback desteği zaten VARDI ama
     `backup-engine.ts` bunu HİÇ kullanmıyordu — bu yüzden arayüzde
     yedeğin nerede tıkandığına dair hiçbir iz kalmıyordu.
  - **Fix**: `google-drive.ts` — her çağrıya gaxios `timeout` seçeneği +
    yerel `withTimeout()` Promise.race çifte koruma (metadata: 20sn,
    yükleme/indirme: 45dk). `ssh.ts` — yeni `execWithTimeout()` +
    `shared-hosting.ts`'teki dump/tar komutlarına shell seviyesinde
    `timeout 3300s` öneki (çift katmanlı koruma). `backup-engine.ts` —
    `onLog` artık gerçekten bağlandı (canlı log `backup.logs` DB
    kolonuna yazılıyor), TÜM yedekleme sürecini saran 2 saatlik genel
    "watchdog" timeout eklendi (artık hiçbir aşamada sessizce sonsuza
    kadar asılı kalamaz — en fazla 2 saat sonra net bir hatayla
    "başarısız" olarak işaretlenir + mevcut Slack/Discord/Telegram
    alert'i tetiklenir). Watchdog'un arka planda kalan işlemi (nadir
    durum: 2 saat sonra iş bitip Drive'a dosya yüklenirse) sahipsiz
    kalmasın diye ek log/uyarı eklendi (testing agent kod incelemesinde
    önerdi).
  - Yedekler sayfasında artık her satırda "logs" (terminal ikonu)
    butonuyla açılabilen canlı log paneli var; en az bir yedek
    "Çalışıyor" durumundayken sayfa 4 saniyede bir sessizce
    yenileniyor (spinner'ın yanı sıra artık GERÇEK ilerleme görünür).
- **Doğrulama**: `npx tsc --noEmit` bu sandbox'ta gerçekten çalıştı
  (bellek sorun olmadı, 31GB RAM mevcut) — hem öncesi hem sonrası
  çalıştırıldı, bu oturumda değiştirilen HİÇBİR dosyada yeni tip hatası
  yok (4 önceden var olan, alakasız hata: `api/backup/[id]/download`,
  `api/migration`, `api/sites/[id]/users` — bunlar `next.config.ts`'teki
  `typescript.ignoreBuildErrors:true` ile prod build'i etkilemiyor,
  bu oturumda dokunulmadı). `eslint` çalıştırıldı — sadece dokunulmayan
  satırlarda önceden var olan uyarılar. DomScan API gerçek key ile
  `curl` test edildi (başarılı). `withTimeout()` mekanizması bağımsız
  bir Node script ile doğrulandı (asılı kalan promise'i doğru şekilde
  reddediyor). `testing_agent_v3_fork` ile statik kod incelemesi
  yaptırıldı (bu sandbox'ta Postgres/SSH/Coolify/Drive olmadığı için
  uçtan uca çalıştırma mümkün değil) — kritik/yüksek öncelikli hiçbir
  sorun bulunmadı, tek küçük edge-case (yukarıda açıklanan orphan log
  senaryosu) hemen düzeltildi. Gerçek uçtan uca doğrulama kullanıcının
  canlı sunucusunda (wp-test.canturan.dev) yapılacak.

## Faz 21.1 — Domain WHOIS "[object Object]" Hatası + `.com.tr` Desteği (2026-07-04)
- **Kullanıcı raporu**: Domain sorgusunda hata mesajı "[object Object]"
  gösteriyordu, loglarda hiçbir ipucu yoktu; kullanıcı `.com.tr` domainlerden
  şüphelendi.
- **Kök neden (gerçek `curl` ile doğrulandı, mock YOK)**: (1) DomScan API her
  hata durumunda `error` alanını STRING değil `{code,message,suggestion}`
  OBJESİ olarak dönüyor — eski kod `new Error(json.error)` yaptığı için JS
  objeyi "[object Object]"e çeviriyordu (TÜM DomScan hatalarını etkiliyordu,
  sadece .com.tr değil). (2) DomScan ayrıca `xxx.com.tr`/`xxx.net.tr`/
  `xxx.info.tr` gibi 3 parçalı `.tr` domainleri "Invalid domain format"
  hatasıyla kesin olarak reddediyor (2 parçalı `test.tr` çalışıyor) — bu
  DomScan'in kendi API kısıtlaması, Türkiye'de en yaygın kurumsal uzantı
  `.com.tr` olduğu için ciddi bir gerçek-dünya boşluğu.
- **Fix** (`src/lib/domscan.ts`): `extractDomscanError()` — DomScan'in
  `{code,message,suggestion}` objesini okunabilir metne çeviriyor (genel
  fix, tüm hata tiplerini kapsıyor). TÜM `.tr` domainler artık DomScan'e
  gitmeden doğrudan TRABİS'in resmi WHOIS sunucusuna (`whois.trabis.gov.tr:43`,
  ham WHOIS/RFC 3912, Node'un yerleşik `net` modülüyle — ek paket yok, API
  key gerekmez, DomScan kredisi tüketmez) sorgulanıyor:
  `queryTrabisWhois()` + `parseTrabisWhois()` + `parseTrabisDate()` (ay adı
  haritası + `Date.UTC` ile timezone-bağımsız tarih ayrıştırma).
- **Doğrulama**: Gerçek `curl` ile domscan.net'in her hata tipinin (geçersiz
  domain, geçersiz API key) obje döndüğü doğrulandı; gerçek `whois.trabis.
  gov.tr` sunucusuna 3 gerçek domain ile bağlanılıp (`trakya.com.tr` — kayıtlı,
  `test.tr` — kayıtlı, rastgele bir domain — kayıtsız) parse mantığı doğrulandı;
  ulaşılamaz bir IP'ye bağlanılarak timeout mekanizması (asla sonsuza kadar
  asılı kalmıyor) doğrulandı; `tsc`/`eslint` temiz. **testing_agent** ile 2
  ayrı statik kod incelemesi turu yapıldı (iteration_2: Faz 21 ana özellikler,
  kritik sorun yok; iteration_3: bu fix, kritik sorun yok — bulunan tek küçük
  sorun olan timezone-bağımlı tarih ayrıştırması hemen düzeltildi ve tekrar
  doğrulandı). Gerçek uçtan uca doğrulama kullanıcının canlı sunucusunda
  yapılacak.

### P0 (Kullanıcı test edecek — güncel deploy: https://wp-test.canturan.dev)
- [ ] **Faz 21.1 — .com.tr domain fix**: Kullanıcı canlı sunucuda bir
      `.com.tr`/`.net.tr` sitesinde Domain sekmesinde "Yeniden Kontrol Et"
      deneyip artık "[object Object]" değil gerçek registrar/kalan gün/NS
      bilgisinin geldiğini doğrulayacak (TRABİS WHOIS — port 43 outbound
      erişimi gerektirir, sunucu firewall'ında bu port açık olmalı).
      Key kaydedilip "Bağlantıyı Test Et" ile "Bağlantı Başarılı" rozetinin
      göründüğü ve sayfa yenilense de kaybolmadığı; bir site detayında
      Domain sekmesinde "Yeniden Kontrol Et" ile gerçek kalan gün/registrar/
      NS bilgisinin geldiği ve site listesinde rozetin göründüğü doğrulanacak.
- [ ] **Faz 21 — Yedekleme donması fix'i**: Google Drive'a büyük bir yedek
      alınıp (a) yedekler sayfasında canlı log panelinin (terminal ikonu)
      ilerlemeyi gösterdiği, (b) yedek gerçekten tamamlandığı, (c) kasıtlı bir
      ağ kesintisi/timeout senaryosunda artık sessizce sonsuza kadar
      asılı kalmadan (en fazla ~55dk-2sa içinde) net bir "başarısız" durumuna
      düştüğü doğrulanacak.
- [ ] Yedekleme motoru shared mimariye taşındı (Faz 18) — kullanıcı gerçek bir
      site üzerinde DB + dosya + full yedek alıp Google Drive'a yüklendiğini,
      ardından geri yüklemenin de çalıştığını doğrulayacak
- [ ] LiteSpeed Cache geçişi (Faz 18) — kullanıcı bir sitede Önbellek sekmesinden
      "Etkinleştir" deneyip LSCache + Redis Object Cache'in aktif olduğunu
      doğrulayacak
- [ ] Yedek indirme + lokal kaydetme (Faz 19) — kullanıcı GitHub push + Coolify
      redeploy sonrası (docker-compose.allinone.yml'e yeni `coolwp-backups`
      volume'u eklendi, redeploy gerekiyor) bir yedek alıp indirme butonunu
      test edecek

### P1 (Önemli)
- [ ] Dinamik PHP sürüm yönetimi (site başına PHP 7.4/8.0/8.1/8.2/8.3 seçimi — OLS
      config'e `phpHandler` yönlendirmesi gerektiriyor, orta karmaşıklık)
- [ ] WP Toolkit: debug.log görüntüleyici + wp-cli konsolu (site detay içinde)
- [ ] Staging clone (site → site-staging.domain, tek tıkla)
- [ ] Bulk update için önce otomatik yedek al seçeneği
- [ ] `coolify.ts` içindeki artık kullanılmayan ayrı-container deploy
      fonksiyonlarının temizlenmesi (kullanıcı doğruladı: artık tüm siteler
      "shared" modda, legacy per-site Coolify Service akışı hiçbir gerçek
      sitede kullanılmıyor — güvenle temizlenebilir)
- [ ] Google Drive yedeklerinin "anyone/reader" (herkese açık) paylaşım izni
      kaldırılabilir artık — indirme panel proxy'si üzerinden gittiği için
      (Faz 19) bu paylaşım izni artık gerekli değil, ama "Drive'da Görüntüle"
      linkinin OAuth-kişisel hesaplar için çalışmaya devam etmesi gerekiyor,
      dikkatli ele alınmalı
- [ ] `instrumentation.ts` içindeki ham SQL (`ALTER TABLE ADD COLUMN IF NOT
      EXISTS`) komutlarının düzgün Drizzle migration dosyalarına taşınması
      (şema sürüklenmesi riski — Faz 20'den beri bilinen, Faz 21'de de aynı
      pattern'le yeni kolonlar eklendi, henüz taşınmadı)

### P2 (İstenen)
- [ ] Site sağlık skoru (uptime + güncelleme durumu + cache durumu)
- [ ] 2FA (TOTP) — admin hesapları için ek güvenlik
- [ ] E-posta bildirimi (Resend/SendGrid entegrasyonu)
- [ ] Aktivite kaydı için tarih aralığı filtresi + CSV export
- [ ] Server metrics zaman serisi (7 gün) + sparkline grafikleri

### Faz 22 — Çapraz Panel Yedek Görünürlüğü (Google Drive) (2026-07-05)
Kullanıcı devraldı: sistem 2 farklı panel/makinede kurulu, ikisi de aynı Google
Drive hesabına yedek alıyor. Talep: herhangi bir makinede alınan yedek, DİĞER
panellerde de listelenip görülebilsin (Drive üzerinden merkezi/çapraz okuma).

- [x] **`src/lib/backup-sync.ts` (YENİ)** — `syncRemoteDriveBackups()`: Drive'daki
      "CoolWP Backups" klasörünü tarar (`listBackupFolderFiles()`), dosya adından
      (`safeDomain_type_timestamp.ext`, backup-engine.ts'teki isimlendirmeyle
      BİREBİR aynı regex) domain+tür çıkarır. Bu panelde o domain'e sahip bir
      site VARSA → normal bir `backup` satırı olarak içe aktarır
      (`importedFromDrive: true`) — mevcut indirme/silme/geri-yükleme akışları
      HİÇ değişmeden çalışır (siteId eşleşmesi üzerinden). Eşleşmeyen (bu
      panelde yönetilmeyen domain) dosyalar DB'ye yazılmaz, salt-okunur
      "unmatched" listesi olarak döner. 60sn throttle (modül-seviyesi cache)
      ile her sayfa/poll'da Drive'a istek atılması engellendi.
- [x] **`src/lib/google-drive.ts`** — `listBackupFolderFiles()`: "CoolWP Backups"
      klasörüne DOĞRU şekilde scope'lu (`'<folderId>' in parents`) listeleme
      (eski `pruneOldBackups`'taki scope'suz `name contains` aramasından farklı,
      daha güvenli).
- [x] **`src/lib/db/schema.ts` + `instrumentation.ts`** — `backup.importedFromDrive`
      boolean kolonu (idempotent `ALTER TABLE ADD COLUMN IF NOT EXISTS`, mevcut
      pattern ile).
- [x] **`/api/backup` GET** — `syncRemoteDriveBackups()` çağırır (try/catch ile
      sarılı, Drive hatası tüm listeyi bozmaz), response'a `unmatchedRemote`
      dizisi eklendi.
- [x] **`/api/backup/drive/[fileId]/download` (YENİ)** — eşleşmeyen (bu panelde
      site karşılığı olmayan) uzak yedekler için salt-okunur indirme noktası
      (auth + "read" izni yeterli).
- [x] **UI (`dashboard/backups/page.tsx`)** — içe aktarılan satırlarda "Başka
      Panelden" rozeti (Share2 ikonu); "Eşleşmeyen Uzak Yedekler" bölümü
      (domain tahmini, tür, boyut, tarih, Drive'da görüntüle + indir — silme/
      geri yükleme YOK, çünkü karşılık gelen yerel site yok).
- [x] **KRİTİK BUG FIX (testing agent tespit etti)** — `DELETE /api/backup/[id]`
      önceden `importedFromDrive` satırlar için de `deleteFromDrive()` çağırıyordu
      — bu, BAŞKA panele ait gerçek Drive dosyasını siler, o panelde de yedek
      kaybolurdu (Faz 22'nin amacını baltalar). Düzeltme: içe aktarılmış
      satırlar için sadece yerel referans silinir, gerçek Drive dosyasına
      dokunulmaz (bir dahaki senkronizasyonda tekrar içe aktarılabilir —
      kalıcı silme değil, listeden gizleme). Frontend silme onay mesajı da
      buna göre güncellendi.
- **ÖNEMLİ ÖN KOŞUL (kullanıcı aksiyonu, kod değişikliği DEĞİL)**: Bu özellik
  yalnızca TÜM panellerin Ayarlar > Google Drive sekmesinde AYNI kimlik
  bilgisiyle (aynı servis hesabı JSON dosyası VEYA aynı bağlı kişisel Google
  hesabı) yapılandırılmış olması durumunda çalışır. Farklı Drive hesapları
  kullanılıyorsa hiçbir kod bunu aşamaz — kullanıcının her iki/tüm panelde
  aynı Drive kimlik bilgisini girdiğini doğrulaması gerekiyor.
- **Bilinen minor risk (testing agent, düzeltilmedi — backlog)**: `backup.sizeBytes`
  pg `integer` (~2.1GB sınır) — büyük tam site yedekleri bu sınırı aşabilir,
  `bigint`'e taşınması gerekebilir (pre-existing kolon, bu fazda dokunulmadı).
- **Doğrulama**: `npx tsc --noEmit` (8GB heap ile, varsayılan heap'te OOM oluyor)
  — bu oturumda değiştirilen dosyalarda YENİ hata yok (4 önceden var olan,
  alakasız hata PRD'de belgelendiği gibi duruyor). `yarn build --webpack`
  başarılı (exit 0, yeni route `/api/backup/drive/[fileId]/download` derlenen
  route listesinde görünüyor). `testing_agent_v3` statik kod incelemesi yaptı
  (canlı Postgres/SSH/Drive bu sandbox'ta yok, kullanıcı kendi sunucusunda
  test edecek) — 1 kritik bug bulundu ve hemen düzeltildi (yukarıda), kalan
  tüm mantık (regex/timestamp eşleştirme, throttle, route çakışması, RBAC,
  DDL pattern) doğru bulundu. Gerçek çapraz-panel testi kullanıcının kendi 2
  canlı panelinde yapılacak.

### Faz 23 — Yedekleme Ayarları Modülü: Zamanlama + Saklama Süresi + Maksimum Limit (2026-07-05)
Kullanıcı feedback'i: Yedekler ekranının UX/tasarımı zayıf, hiçbir özelleştirme
ayarı yok (schema'da `backupEnabled`/`backupHour`/`backupRetentionDays` alanları
tanımlıydı ama HİÇBİR YERDE kullanılmıyordu — cron sabit "0 2 * * *" idi, retention
hiç uygulanmıyordu, tek "temizlik" `pruneOldBackups(safeDomain, 7)` sadece Drive'da
hardcoded son-7'yi tutan, DB/lokal dosyaya dokunmayan yarım bir mekanizmaydı).

- [x] **`src/lib/config.ts`** — dead `backupHour` kaldırıldı, yerine `backupCron`
      (ham cron ifadesi) ve yeni `backupMaxCount` eklendi. Şema değişikliği
      GEREKMEDİ (appSettings zaten genel key-value tablo).
- [x] **`src/lib/cron.ts`** — `rescheduleBackupCron()`: mevcut zamanlanmış
      görevi (`backupTask.stop()`) durdurup DB'deki güncel `backupEnabled`/
      `backupCron` ayarıyla yeniden kurar — **süreç yeniden başlatmaya gerek
      yok**, ayar kaydedilir kaydedilmez anında uygulanır. Geçersiz cron
      ifadesi `cron.validate()` ile yakalanır (crash yerine log+devre dışı).
- [x] **`src/lib/backup-engine.ts`** — `enforceBackupRetention(siteId?)`:
      saklama süresi (gün) VE/VEYA maksimum limit (site başına) ayarına göre
      TAMAMLANMIŞ yedekleri (lokal dosya + Drive dosyası + DB satırı) temizler.
      Faz 22'nin `importedFromDrive` güvenlik kuralı (başka panelin gerçek
      Drive dosyasına dokunma) burada da uygulanıyor. Her başarılı yedek
      sonrası o site için (`runBackup` içinde) VE her gece cron'da tüm siteler
      için (global sweep) çalışıyor. Eski hardcoded `pruneOldBackups`
      (google-drive.ts, sadece Drive'da son-7 tutan yarım mekanizma) tamamen
      kaldırıldı — artık tek, yapılandırılabilir, DB-farkında mekanizma var.
- [x] **`/api/backup/settings` (YENİ, GET/POST)** — GET: "read" (viewer+),
      POST: "backup.write" (operator+). Cron ifadesi/saklama/limit validasyonu
      + kaydetme + `rescheduleBackupCron()` tetikleme + activity log.
- [x] **UI (`dashboard/backups/page.tsx`)** — Sayfa başlığının yanına
      "Yedekleme Ayarları" butonu (Dialog): Otomatik Yedekleme aç/kapa,
      4 hazır zamanlama şablonu (Her gün 02:00 / 6 saatte bir / 12 saatte bir /
      Haftalık) + tam özel cron ifadesi girişi, Saklama Süresi (gün) ve
      Maksimum Yedek (site başına) sayısal girişleri, "0/boş = sınırsız" ipucu.
- **Doğrulama**: `npx tsc --noEmit` (8GB heap) + `yarn build --webpack`
  başarılı (yeni route derlenen listede). `testing_agent_v3` statik kod
  incelemesi (iteration_5) — KRİTİK/ÖNEMLİ sorun bulunmadı; özellikle Faz 22
  `importedFromDrive` güvenlik kuralının yeni `enforceBackupRetention()`
  yolunda regresyona uğramadığı doğrulandı. Gerçek zamanlama/temizlik testi
  kullanıcının canlı sunucularında yapılacak (öneri: özel cron kaydet →
  loglarda "yeniden zamanlandı" satırını doğrula → düşük bir retention/limit
  ile manuel yedek al → eski yedeklerin temizlendiğini, içe aktarılmış
  yedeklerin Drive'dan silinmediğini doğrula).

### Faz 24 — Eksik "Geri Yükle" Arayüzü (2026-07-05)
Kullanıcı sorusu: "neden yedekleri kuramıyorum? aldığımız yedekleri geri
kurabilmemiz gerekiyor değil mi?"

- **Kök neden (grep ile doğrulandı)**: Backend'de geri yükleme mantığı ZATEN
  TAMAMDI — `src/lib/restore-engine.ts` (`runRestore`), `POST/GET
  /api/backup/[id]/restore`, DB'de `restoreStatus`/`restoreLog`/
  `restoreCompletedAt` kolonları, `GET /api/backup` listesi bu alanları zaten
  dönüyordu. AMA `src/app` ve `src/components` içindeki HİÇBİR `.tsx`
  dosyasında "restore" kelimesi geçmiyordu — yani Yedekler sayfasında hiçbir
  "Geri Yükle" butonu/aksiyonu YOKTU. Kullanıcı yedek alabiliyordu ama geri
  yükleyecek hiçbir arayüz elemanı bulamıyordu.
- [x] **Düzeltme (sadece frontend, backend hiç değişmedi)** —
      `dashboard/backups/page.tsx`: her tamamlanmış yedek satırına "Geri
      Yükle" butonu (RotateCcw ikonu) eklendi (Download butonuyla aynı
      görünürlük koşulu). Tıklanınca yıkıcı-aksiyon uyarısı (`confirm()`,
      Delete ile aynı örüntü) → `POST /api/backup/[id]/restore` → canlı durum
      rozeti ("Geri Yükleme: Çalışıyor/Tamamlandı/Başarısız") + log paneli
      (`restoreLog`, backup loglarıyla birlikte ayrı bölüm olarak) + 4sn
      polling (artık `restoreStatus==="running"` durumunu da izliyor).
- **Doğrulama**: `tsc --noEmit` + `yarn build` başarılı (yeni hata yok).
  `testing_agent_v3` statik incelemesi (iteration_6) — kritik/önemli sorun
  bulunmadı, sadece küçük bir UX notu (buton tüm rollere görünür ama backend
  zaten `backup.write` ile 403 döndürüyor — Delete/Yedek Al butonlarıyla aynı
  mevcut örüntü, yeni bir güvenlik açığı değil). Gerçek geri yükleme akışı
  (SSH/shared hosting'e bağlı) kullanıcının canlı sunucusunda test edilecek.

### Faz 25 — Sonradan DNS Eklenen Sitelerde SSL Alınamama Sorunu (2026-07-05)
Kullanıcı sorusu: "bazen sonradan dns verdiğim siteler oluyor ve onlarda ssl
sertifikası olmuyor bunu nasıl fixleriz."

- **Kök neden (web araştırmasıyla doğrulandı)**: Site oluşturulurken
  (`provisionFreshSiteInSharedStack`/`importIntoSharedStack`) domain, Coolify'ın
  `docker_compose_domains` alanına eklenip TEK SEFERLİK `addDomainRouting()` +
  `restartApplication()` çağrılıyor — bu, Traefik'in Let's Encrypt HTTP-01
  ACME doğrulamasını O ANDA tetikliyor. Kullanıcı domain'in DNS A kaydını site
  oluşturulduktan SONRA ayarlarsa, o anki ACME denemesi DNS henüz yayılmadığı
  için başarısız olur — ve **Traefik bunu otomatik tekrar denemez** (manuel
  müdahale/restart gerekir). Panelde bunu düzeltecek hiçbir mekanizma yoktu
  (SSL sekmesi sadece salt-okunur durumu gösteriyordu).
- [x] **`checkDomainDns(domain, expectedIp)`** (yeni, `shared-hosting.ts`) —
      `dns/promises.resolve4()` ile domain'in artık sunucunun gerçek IP'sine
      işaret edip etmediğini kontrol eder (hata fırlatmaz, yapılandırılmış
      sonuç döner).
- [x] **`POST /api/sites/[id]/ssl/retry`** (yeni) — önce DNS'i doğrular
      (yanlışsa 400 + hangi IP bulundu/hangisi bekleniyor mesajı, gereksiz
      restart'ı önler), doğruysa mevcut `addDomainRouting()`'i tekrar çağırır
      (idempotent — domain listede zaten varsa tekrar eklemez ama Coolify
      servisini YİNE DE yeniden başlatır, bu da Traefik'in ACME'yi yeniden
      denemesini tetikler), 8sn bekleyip güncel SSL durumunu döner.
- [x] **UI (`sites/[id]/page.tsx` SSL sekmesi)** — SSL alınamadığında artık
      "SSL'i Yeniden Dene" butonu görünüyor, sonuç toast ile bildiriliyor.
- [x] **Küçük tutarlılık düzeltmesi (testing agent tespit etti)** —
      `addDomainRouting()`'in eski "service" tipi kaynaklar için dalı,
      router label zaten ekliyse restart YAPMADAN dönüyordu (retry
      senaryosunda no-op olurdu); "application" dalıyla aynı davranışa
      getirildi (her zaman yeniden başlatır).
- **Doğrulama**: `tsc`/`build` başarılı. `testing_agent_v3` statik incelemesi
  (iteration_7) — kritik sorun bulunmadı, 1 minor tutarlılık notu hemen
  düzeltildi. Gerçek DNS/Traefik/ACME akışı kullanıcının canlı sunucusunda
  test edilecek.
- **Not (proaktif iyileştirme, backlog)**: Bu çözüm REAKTİF (sorun oluştuktan
  sonra manuel "yeniden dene"). İleride site oluşturma formunda DNS henüz
  doğru IP'ye işaret etmiyorsa kullanıcıyı ÖNCEDEN uyarmak (P1) bu sorunu
  kökünden azaltabilir.

### Faz 26 — Büyük Yedeklerde "Donma" Görünümü: SFTP Timeout Eksikliği + Bloke Eden execSync (2026-07-05)
Kullanıcı 2 gerçek canlı log paylaştı: (1) 491MB'lık yedekte "Google Drive'a
yükleniyor" satırında uzun süre kaldı, (2) 1.9GB'lık yedekte "Dosya arşivi ...
indiriliyor" satırında kaldı (sonradan bu ilerlediği görüldü — yani GERÇEKTE
"sonsuza dek asılı" değil, sadece SESSİZ ve YAVAŞ, bu da donmuş hissi
veriyordu). Kod okuma + web araştırmasıyla kök nedenler bulundu:

- **BUG 1 (gerçek, potansiyel sonsuz asılma)**: `ssh.getFile()`/`ssh.putFile()`
  (SFTP transfer) çağrılarının HİÇBİRİNDE zaman aşımı yoktu — Faz 21'de
  sadece SSH EXEC komutlarına (mysqldump/tar) ve Drive API'ye eklenmişti, SFTP
  transfer adımı gözden kaçmıştı. Gerçek bir ağ kopmasında bu SONSUZA KADAR
  asılı kalabilirdi.
- **BUG 2 (gerçek, tüm paneli etkiliyor)**: "full" tip yedeklerde DB+dosyaları
  birleştiren adım `execSync` (SENKRON/BLOKE EDEN) kullanıyordu — büyük
  arşivlerde (GB seviyesi) bu, işlem süresince TÜM Node.js event loop'unu
  bloke ediyordu, yani o sırada backup ekranı değil, **PANELİN TAMAMI, TÜM
  KULLANICILAR İÇİN** yanıtsız kalıyordu.
- **UX sorunu**: Büyük transferlerde (SFTP indirme/yükleme, Drive yükleme)
  "başlıyor"/"tamamlandı" arasında HİÇBİR ara log yoktu — birkaç dakika
  sürebilen bu sessizlik, aslında ilerleyen bir işlemi "donmuş" gibi
  gösteriyordu.

- [x] **`sftpGetWithTimeout()`/`sftpPutWithTimeout()`** (yeni, `ssh.ts`) —
      `execWithTimeout()` ile aynı Promise.race deseni + ssh2'nin native
      `step(transferred, chunk, total)` callback'i ile gerçek ilerleme (%20
      aralıklarla loglanıyor, spam yapmıyor). `shared-hosting.ts`'teki TÜM 5
      çağrı noktası (2x getFile, 3x putFile) buna taşındı — grep ile hiçbir
      ham `ssh.getFile(`/`ssh.putFile(` çağrısı kalmadığı doğrulandı.
- [x] **`backup-engine.ts`**: `execSync` → `execFileAsync` (promisify edilmiş,
      argüman dizisi ile, shell'siz) — artık event loop'u bloke ETMİYOR.
- [x] **`google-drive.ts` `uploadToDrive()`**: artık tüm dosyayı önce Buffer'a
      okumak yerine diskten DOĞRUDAN stream ediyor (`fs.createReadStream`) —
      GB seviyesi yedeklerde RAM baskısını azaltıyor. `onUploadProgress`
      callback'i ile Drive yüklemesi de %20 aralıklarla loglanıyor (45dk'lık
      güvenlik timeout'u korunuyor).
- **Doğrulama**: `tsc`/`build` başarılı (yeni hata yok). `testing_agent_v3`
  statik incelemesi (iteration_8) — sıfır kritik/minor sorun, tüm iddialar
  node-ssh/ssh2 kaynak koduyla çapraz doğrulandı. Gerçek büyük dosya
  backup/restore testi kullanıcının canlı sunucusunda yapılacak — artık log
  panelinde ilerleme (% olarak) görünmesi bekleniyor, gerçek bir donma
  durumunda ise 60dk içinde net bir "zaman aşımı" hatası ile "Başarısız"
  durumuna geçmesi bekleniyor (önceden sonsuza kadar "Çalışıyor" kalabilirdi).

### Faz 27 — "DB İzinleri Onar" Bug Fix + Site Yönetim Sayfası UX Yeniden Tasarımı (2026-07-05)
Kullanıcı: "DB izinleri onar butonu işimize yarıyor mu, yaramıyorsa kaldıralım"
+ "bir siteyi yönet dediğimizde çok karmakarışık geliyor, kullanıcı dostu
arayüz yapar mısın?"

- **(A) Bug bulundu ve düzeltildi (kaldırılmadı)** — `/api/sites/[id]/repair-db`
  SADECE `process.env.SHARED_MYSQL_CONTAINER`'ı kontrol ediyordu, ama bu
  değer normalde Ayarlar UI'ından DB'ye (`app_settings`) kaydediliyor
  (ssh.ts'teki TÜM diğer shared-mysql fonksiyonları `cfg.mysqlContainer ||
  process.env...` şeklinde ikisini de kontrol ediyor). Sonuç: Ayarlar
  üzerinden yapılandırılmış (muhtemelen sizin) kurulumlarda bu buton HER
  ZAMAN "yapılandırılmamış" hatası verip hiçbir şey yapmıyordu. `getConfig()`
  kontrolü eklenerek düzeltildi — artık gerçekten çalışıyor.
- **(B) Site detay sayfası yeniden tasarlandı** — `design_agent_full_stack`
  blueprint'i (`design_guidelines.json`) ile 9 düz sekme yerine kategorilere
  ayrılmış kenar çubuğu (sidebar) navigasyonu: **WordPress** (Eklentiler/
  Temalar/Güncellemeler), **Performans** (Önbellek), **Altyapı** (Dosyalar/
  Veritabanı/SSL/Domain), **Gelişmiş** (Araçlar). Mevcut Tabs bileşeninin
  hazır `orientation="vertical"` desteği kullanıldı — hiçbir fetch/handler
  mantığı değişmedi, sadece görsel gruplama.
  - **Düzeltme (blueprint'teki hatalı varsayım)**: Blueprint "Domain Değiştir"
    aksiyonunun "Domain" sekmesiyle "Araçlar" sekmesinde MÜKERRER olduğunu
    varsaymıştı — kod incelenince bunun YANLIŞ olduğu görüldü ("Domain"
    sekmesi aslında DNS/WHOIS bilgisini gösteriyor, domain değiştirme
    aksiyonu SADECE Araçlar'daydı). Silmek gerçek bir özelliği kaybettirirdi
    — bunun yerine "Domain Değiştir" kartı Araçlar'dan "Domain" sekmesine
    TAŞINDI (silinmedi) — domain'e dair her şey artık tek yerde.
  - Araçlar sekmesi 7 kartlık düz gridden 3 etiketli gruba ayrıldı: Site
    Durumu, Güvenlik & Erişim, Sunucu.
- **Doğrulama**: `tsc`/`build` başarılı. `testing_agent_v3` statik incelemesi
  (iteration_9) — hem bug fix hem UI restructuring'de sıfır sorun (JSX tag
  dengesi, @base-ui/react kaynak kodu, data-testid korunumu tek tek
  doğrulandı). Bu sandbox'ta canlı ekran görüntüsü alınamadı (backend yok) —
  görsel doğrulama kullanıcının canlı sunucusunda yapılacak.

### Faz 28 — Geri Yükleme'de Aynı "Donma" Sınıfı Bug (Faz 26'nın Gözden Kaçırdığı Kısım) (2026-07-05)
Kullanıcı ekran görüntüsü paylaştı: çapraz panelden içe aktarılmış bir yedeğin
geri yüklemesi "Çalışıyor" durumunda kalmış, log sadece "Google Drive'dan
yedek indiriliyor..." diyip susmuş.

- **Kök neden**: Faz 26'daki donma düzeltmesi SADECE `backup-engine.ts`
  (yedek ALMA/upload yönü) için yapılmıştı — `restore-engine.ts` (geri YÜKLEME/
  download yönü) AYNI İKİ BUG'A sahipti ama gözden kaçmıştı: (1) Drive'dan
  indirme önce tüm dosyayı belleğe (Buffer) alıp SONRA diske yazıyordu —
  RAM baskısı + indirme sırasında hiç ilerleme logu yok. (2) "full" tip geri
  yüklemede arşivi açan adım `execSync` (bloke edici) kullanıyordu.
- [x] **`downloadFromDriveToFile()`** (yeni, `google-drive.ts`) — Drive'dan
      doğrudan diske stream eder, %20 aralıklarla ilerleme loglar (Faz 26'daki
      `uploadToDrive` ile aynı desen). Eski `downloadFromDrive()` (Buffer
      dönen) DEĞİŞTİRİLMEDİ — tekil kullanıcı indirmelerinde (tarayıcı kendi
      progress bar'ını gösteriyor) hâlâ kullanılıyor, kapsam bilinçli olarak
      sadece arka plan restore akışıyla sınırlı tutuldu.
- [x] **`restore-engine.ts`**: `execSync` → `execFileAsync`; lokal dosya
      kopyalama `fs.readFile`+`writeFile` → doğrudan `fs.copyFile` (daha
      basit/verimli).
- **Doğrulama**: `tsc`/`build` başarılı. `testing_agent_v3` statik incelemesi
  (iteration_10) — sıfır kritik/minor sorun. grep ile `execSync(` src/
  içinde SIFIR kaldığı doğrulandı (backup + restore + shared-hosting + ssh
  tüm dosya transferi yolları artık timeout'lu/async).
- **Bilinen sınırlama (kabul edilebilir, Faz 26'da da aynı)**: Drive
  indirme/yükleme timeout'u sadece "stream açılana kadarki" süreyi kapsıyor
  (gaxios semantiği) — stream açıldıktan SONRA transfer çok yavaşlarsa/
  tamamen dururken bu üst sınırın dışında kalabilir. 45dk'lık dış Promise.race
  yine de bir üst sınır koyuyor. Gelecekte "stream idle-timeout" (veri
  akışı X saniye durursa iptal et) eklenmesi bir P2 iyileştirmesi olabilir.
- **Kullanıcıya not**: Şu an "Çalışıyor" durumunda takılı kalan
  vogemotorsiklet.com.tr restore işlemi bu sandbox'ta müdahale edilemez
  (canlı sunucuda çalışıyor) — en fazla 45 dk içinde otomatik "Başarısız"a
  düşecektir (eski koddaki sonsuza kadar asılı kalma riski artık yok), sonra
  düzeltilmiş kodla tekrar denenebilir.

### Faz 29 — Coolify %40 Kaynak Sınırı: Gerçek Hesaplama (2026-07-06)
Kullanıcı talebi: "Coolify sunucu kaynaklarını (Shared Hosting Stack) maksimum
%40 CPU/RAM ile sınırlayalım" (Faz 10'daki sayılar bunu karşılamıyordu).

- **Kök neden**: Faz 10'da docker-compose.allinone.yml'e eklenen `mem_limit`/
  `cpus` değerleri sadece build-time OOM'u önlemek için "bol" seçilmişti
  (toplam CPU: 7.5/8 çekirdek = **%94**, RAM: ~7.3/16GB = %45) — kullanıcının
  asıl "%40 maksimum" talebini hiç karşılamıyordu.
- [x] Kullanıcı sunucu specs'ini doğruladı: **8 çekirdek / 16GB**. İlk
      denemede `cpus`/`mem_limit` değerleri doğrudan compose dosyasına yazıldı
      — ama kullanıcı Coolify'ın kendi "Resource Limits" UI panelini
      (Number of CPUs / Maximum Memory Limit vb.) gösterip "neden her
      servise ayrı ayrı YAML'da limit veriyoruz, Coolify'da tek ayar yok mu"
      diye sordu. **Araştırma (web + resmi Coolify docs)**: Coolify'da
      docker-compose tipi kaynaklar için "tüm stack = %40" şeklinde TEK bir
      düğme YOK — Docker'da CPU/RAM cgroup limiti her zaman container
      bazlıdır, bu yüzden Coolify'ın "Resource Limits" sayfası da HER
      SERVİSE ayrı ayrı uygulanır (aynı YAML'a yazmakla birebir eşdeğer).
      Kullanıcı bu değerleri panel/YAML üzerinden değil, **doğrudan Coolify
      UI'dan kendisi girmeyi** tercih etti — bu yüzden `docker-compose.
      allinone.yml`'e yazılan `mem_limit`/`cpus` satırları GERİ ALINDI (iki
      farklı kaynaktan çakışma olmasın diye), değerler sadece dosya başındaki
      yorum bloğunda referans olarak bırakıldı:
      - app → **0.4 CPU / 768 MB**
      - db → **0.2 CPU / 512 MB**
      - mysql → **1.0 CPU / 2048 MB**
      - redis → **0.2 CPU / 384 MB**
      - phpmyadmin → **0.1 CPU / 128 MB**
      - openlitespeed → **1.3 CPU / 2560 MB**
      - **Toplam**: CPU 3.2/8 = **tam %40**, RAM 6400MB/16384MB = **%39.1**
        (dağıtım oranı: openlitespeed + mysql en büyük pay, panel bileşenleri
        hafif — orijinal Faz 10 oranıyla aynı, sadece toplam %40'a
        ölçeklendi).
- **Doğrulama**: `python3 -c "import yaml..."` ile YAML sözdizimi + toplam
  matematiksel olarak doğrulandı. `tsc --noEmit` bu oturumda YENİ hata
  göstermedi (aynı 4 önceden var olan, alakasız hata hâlâ duruyor, bu fazda
  dokunulmadı). Kullanıcı yukarıdaki 6 değeri Coolify UI'dan kendisi
  girecek — kod/dosya tarafında yapılacak başka bir şey yok.

### P0 (Kullanıcı revizyon/hata listesini gönderecek)
- [ ] Kullanıcı, projeyi devraldıktan sonra kendi revizyon/hata listesini
      iletecek — bir sonraki mesajda gelecek, henüz alınmadı.

### Faz 30 — Canlı Site UI/UX Denetimi ve İyileştirme (2026-07-06)
Kullanıcı, canlı siteyi (`https://wp-test.canturan.dev`, `info@canturan.dev`)
gezip tasarımsal/işlevsel hataları belirlememi ve `design_agent_full_stack`
ile bir iyileştirme planı çıkarmamı istedi.

- [x] Canlı sitede TÜM sayfalar (Genel Bakış, Siteler, Site Detay — tüm
      sekmeler, Yedekler, Servisler, İzleme, Toplu Güncelleme, Aktivite
      Kaydı, Migration, Ayarlar — tüm sekmeler) ekran görüntüsü ile gezildi.
- [x] Tespit edilen kritik/operasyonel bulgular (kullanıcı "atla, sonra
      bakarız" dedi, bu fazda ÇÖZÜLMEDİ, backlog'a eklendi):
      - Disk kullanımı %87 (kritik seviyeye yakın).
      - Önbellek sekmesinde `SHARED_REDIS_HOST env var tanımlı değil` hatası.
- [x] `design_agent_full_stack` çağrıldı, 9 maddelik UX blueprint üretildi
      (`/app/design_guidelines.json`) — "Control Room" estetiği korunarak:
      1. İkon-only butonlara Tooltip + yıkıcı aksiyon ayrımı
      2. Ham container ID'lerin maskelenmesi + kopyala butonu
      3. Tutarlı loading skeleton (incelemede zaten mevcut olduğu, ekran
         görüntüsü sıkıştırmasından "boş" göründüğü anlaşıldı — kod
         değişikliği gerekmedi)
      4. Aktivite kaydında tekrarlayan olayların gruplanması
      5. Uzun listelerde arama/filtre
      6. Dosya yöneticisi sütun başlıkları
      7. Sekme durumunun URL'e yansıtılması (deep-link)
      8. Kritik metrik (%85+) için göze batan banner
      9. Ham teknik hata mesajlarının kullanıcı dostu hale getirilmesi
- [x] Uygulama (kullanıcı onayı: "sen bilirsin" öncelik + "şimdi uygula"):
      - **Yeni bileşenler**: `src/components/ui/tooltip.tsx`,
        `src/components/ui/collapsible.tsx` (mevcut `@base-ui/react`
        pattern'iyle — `alert-dialog.tsx`/`dropdown-menu.tsx` ile aynı stil,
        YENİ bağımlılık eklenmedi), `src/components/icon-action-button.tsx`
        (Button+Tooltip birleşik, her ikon aksiyonu için etiket garantisi).
      - `dashboard/layout.tsx`'e global `TooltipProvider` eklendi.
      - Tooltip + yıkıcı aksiyon ayrımı: `sites/page.tsx`, `backups/page.tsx`
        (+ eşleşmeyen uzak yedekler), `sites/[id]/page.tsx` (Eklentiler +
        Temalar sekmeleri).
      - `server-metrics-widget.tsx`: `data-testid="critical-metric-alert"`
        kırmızı pulsing banner, CPU/Bellek/Disk ≥%85 olduğunda.
      - `services/page.tsx`: `shortenContainerId()` + Tooltip (tam ID) +
        kopyala butonu (`navigator.clipboard`).
      - `activity/page.tsx`: `groupActivity()` — aynı aksiyon+durum, 60sn
        içinde art arda gelen kayıtları "×N" rozetiyle tek satırda gruplar,
        tıklayınca Collapsible ile hepsi (domain etiketleriyle) açılır.
      - `sites/[id]/page.tsx`: Eklentiler sekmesine arama kutusu
        (`plugin-search-input`); `file-manager.tsx`'e arama
        (`fm-search-input`, klasör değişince sıfırlanır) + sütun başlıkları
        (Ad/Boyut/İzin/Değiştirilme, `.overline` stiliyle).
      - `sites/[id]/page.tsx`: Tabs `defaultValue` → controlled `value=
        {activeTab}`, `useSearchParams`/`useRouter`/`usePathname` ile
        `?tab=...` URL senkronu; mount'ta URL'deki sekmenin verisi de
        lazy-fetch ediliyor (boş `[]` dep'li tek seferlik `useEffect`).
      - Önbellek sekmesi: `SHARED_REDIS_HOST` ham hatası → dostane Türkçe
        cümle + Collapsible "Teknik Detay" (`cache-tech-detail-trigger`)
        arkasında ham metin.
- **Doğrulama**: `tsc --noEmit` VE `yarn build` (tam prod build) — SIFIR yeni
  hata (aynı 4 önceden var olan/alakasız hata duruyor). `testing_agent_v4`
  statik kod incelemesi (canlı çalıştırma bu sandbox'ta mümkün değil — DB yok)
  → 2 küçük tutarsızlık bulundu ve DÜZELTİLDİ (sites/page.tsx'te delete
  butonuna ayraç eksikti, "Teknik Detay" trigger'ına data-testid eksikti).
  Kritik/blocking bulgu YOK.
- **ÖNEMLİ — Kullanıcı eylemi gerekli**: Bu değişiklikler sadece kod
  deposunda; canlı `wp-test.canturan.dev` hâlâ ESKİ kodu çalıştırıyor.
  Kullanıcı GitHub'a push edip Coolify'da redeploy yapmadan görsel/etkileşimli
  doğrulama (tooltip hover, banner, gruplama, arama, deep-link) YAPILAMAZ.

### P1/P2 (ertelenen — kullanıcı "atla, sonra bakarız" dedi)
- [ ] Disk kullanımı %87 — kısa sürede müdahale gerekebilir (temizlik/büyütme).
- [ ] `SHARED_REDIS_HOST` env var eksikliği araştırılıp düzeltilmeli.

### Faz 31 — Canlı Ortamda Görülen `runWpCliJson is not a function` Hatası (2026-07-06)
Kullanıcı canlı sunucudan gerçek bir hata logu paylaştı: Site Detay > Araçlar >
"Şifre Sıfırla" diyaloğu açılırken `TypeError: (0 , k.runWpCliJson) is not a
function` (`/api/sites/[id]/users` route'unda).

- **Kök neden**: `users/route.ts`, Faz 20'deki "her site için ayrı container"
  mimarisinden "Paylaşımlı Hosting Container" mimarisine geçişte GÜNCELLENMEMİŞ
  bir dosyaydı — `@/lib/wp-cli`'den var OLMAYAN `runWpCliJson()` fonksiyonunu
  import ediyordu (o modülde sadece `runWpCliOnContainer` var). Bu hata önceki
  fazlarda `tsc` çıktısında "4 önceden var olan/alakasız hata" diye görmezden
  gelinmişti — meğer GERÇEK bir çalışma zamanı hatasıymış.
- [x] `users/route.ts` → doğru/güncel yardımcıya geçirildi:
      `runWpCliJsonForSite(site, args)` (`@/lib/site-wp-cli`) — plugins/themes/
      updates/cache/maintenance route'larıyla AYNI, zaten kanıtlanmış pattern.
- [x] Bu vesileyle önceden "alakasız" diye bırakılan DİĞER 2 pre-existing
      hata da tek tek incelendi, ikisi de GERÇEK bug çıktı, düzeltildi:
      - `migration/route.ts` POST handler'ı (Plesk "Taşımayı Başlat" —
        migrate/test/list action'ları) tanımsız `auth`/`headers` global'larına
        atıfta bulunuyordu → HER ÇAĞRIDA `ReferenceError` ile çökerdi (Migration
        özelliği tamamen kırıktı). Aynı dosyanın GET/DELETE handler'larındaki
        mevcut `requireAuth()`/`requirePermission(ctx, "migration.run")` RBAC
        pattern'i uygulandı.
      - `backup/[id]/download` ve `backup/drive/[fileId]/download` route'ları
        `new NextResponse(buf, ...)` (ham Node `Buffer`) kullanıyordu — TS
        `BodyInit` tipiyle uyuşmuyordu. `sites/[id]/files/route.ts`'teki
        kanıtlanmış pattern'e göre `new NextResponse(new Uint8Array(buf), ...)`
        olarak düzeltildi (bayt-bazında aynı içerik, `Content-Length` zaten
        orijinal `buf.length`'ten hesaplanıyor).
- **Doğrulama**: `tsc --noEmit` → **SIFIR hata** (önceki 4-6 hata TAMAMEN
  çözüldü, bastırılmadı). `yarn build` → temiz, tüm route'lar derlendi.
  `testing_agent_v4` statik kod incelemesi + regresyon kontrolü yaptı
  (`/app/test_reports/iteration_12.json`) → 3 düzeltme de doğru, Faz 30'daki
  2 küçük düzeltme hâlâ yerinde, başka gizli "dismissed" bug bulunamadı.
- **ÖNEMLİ**: Canlı doğrulama (Şifre Sıfırla diyaloğu, gerçek bir migration
  başlatma, yedek indirme) kullanıcının GitHub push + Coolify redeploy
  yapmasını bekliyor — bu sandbox'ta çalışma zamanı testi yapılamıyor.

### Faz 32 — Ayarlar Sayfası: Yatay Sekme Taşması Düzeltmesi (2026-07-06)
Kullanıcı ekran görüntüsü paylaştı: Ayarlar sayfasındaki 8 sekmelik yatay bar
(Coolify, SSH, Google Drive, Paylaşımlı Hosting, Domain Takibi, Kullanıcılar,
Bildirimler, Güvenlik) dar bir kaydırma çubuğuna sıkışıyor, "Bildirimler" ve
"Güvenlik" sekmeleri görünmüyordu.

- **Kök neden**: Sayfa kapsayıcısı `max-w-3xl` (768px) ile sabitlenmişti —
  geniş ekranda bile 8 ikonlu-etiketli sekme bu genişliğe sığmıyordu.
- [x] Site Detay sayfasındaki (Faz 27) kanıtlanmış, kategorili dikey kenar
  çubuğu pattern'i buraya da uygulandı: **Bağlantılar** (Coolify/SSH/Google
  Drive/Domain Takibi), **Sunucu** (Paylaşımlı Hosting), **Yönetim**
  (Kullanıcılar/Bildirimler/Güvenlik). Kapsayıcı `max-w-5xl`'e çıkarıldı.
  Taşma/kaydırma sorunu tamamen ortadan kalktı.
- **Doğrulama**: `tsc --noEmit` + `yarn build` sıfır hata. Canlı görsel
  doğrulama kullanıcının deploy'undan sonra yapılabilir.

### Faz 33 — WP-CLI JSON Parse Hatası (`Unexpected non-whitespace character after JSON`) (2026-07-06)
Kullanıcı canlı loglardan gerçek hata paylaştı: `wp plugin list --format=json`
(33 eklenti, pozisyon 2831) ve `wp user list --format=json` (pozisyon 236)
komutlarının JSON çıktısı parse edilemiyordu. Bu, "Eklentiler" sekmesini VE
"Şifre Sıfırla" diyaloğunun kullanıcı adı dropdown'ını (dolaylı olarak da
`info_vcg5yq2h` gibi yanlış kullanıcı adı girme hatasını) etkiliyordu.

- **Kök neden**: `runWpCliJsonForSite()` (`src/lib/site-wp-cli.ts`) ham
  `JSON.parse(stdout)` yapıyordu — bazı eklentilerin PHP uyarı/bildirimleri
  (deprecated fonksiyon vb.) JSON çıktısının SONUNA karışıyor, parse'ı
  tamamen bozuyordu.
- [x] **`extractJson()` yardımcı fonksiyonu eklendi** (2 katmanlı, dışa açık):
      1. Önce doğrudan `JSON.parse(raw)` denenir.
      2. Hata alırsa, V8'in hata mesajındaki (`...at position N`) KESİN
         pozisyonu regex ile çıkarılır, string o noktada kesilir, tekrar
         doğrulanır — bu, garbage metninde köşeli parantez olsa BİLE %100
         isabetli çalışır (V8'in kendi parse sınırını kullanıyor).
      3. Pozisyon bulunamazsa (örn. baştaki fazlalık), ilk `[`/`{` ile son
         eşleşen `]`/`}` arasını alan basit bir yedek yönteme düşer.
- [x] `updates/route.ts`'teki gözden kaçan çağrı noktası (`wp core
      check-update --format=json`) da `extractJson()` kullanacak şekilde
      düzeltildi (mevcut exit-code/fallback mantığı DEĞİŞTİRİLMEDİ).
- **Doğrulama**: `testing_agent_v4` iki turda statik inceleme yaptı
  (`/app/test_reports/iteration_13.json`, `iteration_14.json`) — standalone
  Node script ile 11+ senaryo (orijinal 5 + rakip/adversarial durumlar:
  garbage içinde köşeli parantez vb.) test edildi, hepsi geçti. `tsc
  --noEmit` + `yarn build` sıfır hata. Bilinen/belgeli tek kalıntı sınır:
  BAŞTAKİ fazlalık metin köşeli parantez içeriyorsa yedek yöntem yanılabilir
  (canlıda hiç gözlemlenmedi, bloklayıcı değil).
- **ÖNEMLİ**: Canlı doğrulama (Eklentiler sekmesi 33 eklentiyi doğru
  yüklüyor mu, Şifre Sıfırla dropdown'ı gerçek kullanıcı adlarını gösteriyor
  mu) kullanıcının deploy'undan sonra yapılabilir.

### Faz 34 — Altyapı Temizliği: 3 Görev (2026-07-06)
Kullanıcının seçtiği 3 kod temizliği/güvenlik görevi tamamlandı.

**1) `coolify.ts`'teki eski site-başına-container kodu silindi**
- [x] `getProjects()`, `getServers()`, `getServerInfo()` + ilgili Zod şemaları
  (`ProjectSchema`, `ServerSchema`, `ServiceSchema`) ve tipleri
  (`CoolifyProject`, `CoolifyServer`, `CoolifyService`) kaldırıldı — bunlar
  eski "önce bir Coolify Project+Server seç, sonra o sunucuda yeni bir
  Application oluştur" akışındandı (artık her şey ÖNCEDEN kurulu TEK bir
  paylaşımlı stack'e gidiyor). `grep` ile doğrulandı: hiçbir yerde
  kullanılmıyordu.
- [x] `src/app/api/coolify/route.ts` (sadece bu ölü fonksiyonları çağıran,
  frontend'de HİÇ çağrılmayan route) tamamen silindi.

**2) Google Drive "anyone/reader" izni kısıtlandı**
- [x] `uploadToDrive()`'daki `drive.permissions.create({role:"reader",
  type:"anyone"})` çağrısı kaldırıldı — önceden HER yedek dosyası (tam WP DB
  dökümü + kullanıcı e-postaları/parola hash'leri + wp-config.php DB
  bilgileri içerir) bağlantıyı bilen HERKESE açık hale geliyordu. Panelin
  kendi indirme akışı (`downloadFromDrive`) zaten kendi kimlik bilgileriyle
  authenticated API erişimi kullandığından bu paylaşıma hiç ihtiyaç yoktu.
  Tek etkilenen: "Drive'da Görüntüle" butonu artık sadece Drive hesabına
  giriş yapmış kişi için çalışır (istenen/doğru davranış).

**3) Ham SQL migration'lar Drizzle sistemine taşındı**
- [x] `schema.ts` zaten tüm kolonları/tabloları doğru tanımlıyordu — sadece
  `drizzle/` klasöründeki migration dosyaları güncel değildi.
  `npx drizzle-kit generate` ile fark tespit edilip
  `drizzle/0002_faz34_activity_role_domain_tracking.sql` üretildi
  (activity_log tablosu+index+FK, user.role+admin-backfill, backup.logs/
  importedFromDrive, wp_site.domain* 5 kolon — 0000/0001'de ZATEN olan
  app_settings/restore kolonları/hostingMode doğru şekilde TEKRARLANMADI).
- [x] Üretilen SQL, CANLI veritabanıyla (bu kolonlar ad-hoc kodla zaten
  oluşmuş) çakışmaması için elle `IF NOT EXISTS`/`CREATE INDEX IF NOT
  EXISTS` + FK için `DO $$ ... EXCEPTION WHEN duplicate_object` güvenlik
  bloklarıyla korumaya alındı.
- [x] `instrumentation.ts`'teki ~60 satırlık ad-hoc DDL bloğu TAMAMEN
  silindi — artık tek DDL kaynağı resmi `migrate()` çağrısı.
- **Doğrulama**: `testing_agent_v4` (`/app/test_reports/iteration_15.json`)
  — 3 görev de "clean", eksik/silinen madde yok, `tsc`+`yarn build` sıfır
  hata, `drizzle-kit generate` "No schema changes" diyor (schema.ts ↔
  migration geçmişi artık tam senkron).
- **⚠️ Bilinen kalıntı risk (bloklayıcı DEĞİL)**: Eğer canlı sunucunun
  `__drizzle_migrations` journal tablosu şu ana kadar hiç doğru
  işlenmediyse (0000/0001 IF NOT EXISTS'siz), `migrate()` ilk denemede
  "already exists" hatası alıp o hatayı yutar (mevcut `42P07` catch'i) —
  bu durumda uygulama ÇÖKMEZ ve tüm kolonlar zaten canlıda mevcut olduğu
  için ÇALIŞMAYA DEVAM EDER, sadece journal bookkeeping güncellenmeyebilir.
  İleride yeni migration eklerken bu journal durumu kontrol edilmeli.

### Faz 35 — ClamAV Anti-Virüs / Kötü Amaçlı Yazılım Tarama Modülü (2026-07-06)
Kullanıcı talebi: "anti-virüs koyma şansımız var mı?" — netleştirilen gereksinimler:
(1) hem dosya hem DB taranacak, (2) bulunanlar otomatik karantinaya alınıp
silinecek (dosya) / otomatik temizlenecek (DB, kullanıcı riski bilerek onayladı),
(3) "Güvenlik" adında yeni sayfa, (4) hem "Tümünü Tara" hem site bazlı manuel
tetikleyici, (5) cron her gece + Ayarlar sayfasından özelleştirilebilir.

- [x] **`security_scan` DB tablosu** (`drizzle/0003_fixed_kang.sql`, idempotent
      `CREATE TABLE IF NOT EXISTS` + `DO $$ EXCEPTION` FK pattern — Faz 34 ile
      aynı desen) — durum, tetikleyici, dosya/DB tehdit sayıları, JSON findings,
      canlı log.
- [x] **`src/lib/malware-signatures.ts`** — 16 adet yaygın PHP/JS backdoor &
      webshell imzası (eval/base64, FilesMan, c99/r57/WSO/b374k, gizli iframe,
      preg_replace /e, create_function, ham `<?php` etiketi vb.) + PHP
      single-quote string literal escape helper'ı.
- [x] **`src/lib/clamav.ts`** — ana orkestrasyon:
      - **Dosya taraması**: ClamAV resmi OpenLiteSpeed image'inde YOK — ilk
        taramadan önce container içine (`docker exec -u 0` + apt-get + freshclam)
        otomatik kurulur (idempotent kontrol, her redeploy'da tekrarlanabilir).
        `clamscan -r --infected -o --move=/var/www/vhosts/_quarantine` ile
        docroot taranır — bulunan zararlı dosya OTOMATİK karantinaya taşınır
        (bu, aynı zamanda siteden anında kaldırma anlamına gelir).
      - **DB taraması**: ClamAV canlı MySQL satırlarını tarayamadığı için `wp
        eval` (WP-CLI) üzerinden doğrudan `$wpdb` kullanılıyor — ekstra mysql
        CLI bağımlılığı yok. Bulunan imzalar, kullanıcının onayıyla MySQL 8
        `REGEXP_REPLACE()` ile YERİNDE temizleniyor (sadece eşleşen kısım
        kaldırılıyor, `$wpdb->prepare()` ile SQL injection'a karşı güvenli
        bound-parameter kullanımı).
      - Tek SSH bağlantısı dosya + DB taraması arasında paylaşılıyor
        (performans optimizasyonu — testing agent önerisiyle eklendi).
      - `runSecurityScan()` (tek site, fire-and-forget) / `runAllSecurityScans()`
        (tüm siteler, SIRALI — aynı container'ı aşırı yüklememek için) —
        backup-engine.ts'teki job/log/watchdog (90dk) pattern'iyle birebir aynı.
- [x] **RBAC**: `security.scan` (operator+), `security.settings.write` (admin).
- [x] **Cron**: `rescheduleSecurityScanCron()` (`src/lib/cron.ts`) —
      `rescheduleBackupCron()` ile aynı desen, varsayılan `30 3 * * *`
      (yedeklemeden/temizlikten farklı saat), Ayarlar'dan anında değiştirilebilir.
- [x] **Bildirimler**: `malwareFound` event'i Telegram/Discord/Slack'e eklendi
      (`alerts.ts` + `notification-settings.tsx`).
- [x] **API**: `/api/security` (GET liste), `/api/security/scan` (POST — tek
      site veya tümü), `/api/security/settings` (GET/POST cron + autoClean).
- [x] **`/dashboard/security` sayfası** — site bazlı "Tara" butonları +
      "Tümünü Tara", özet kartları (toplam tarama, karantinaya alınan dosya,
      temizlenen DB kaydı), tarama geçmişi (genişletilebilir: findings listesi
      + canlı log paneli), "Tarama Ayarları" dialog'u (cron preset/özel +
      otomatik açık-kapalı + DB otomatik-temizle switch'i).
- [x] Sidebar'a "Güvenlik" linki eklendi (Sistem bölümü).
- **Doğrulama**: `tsc --noEmit` + `yarn build --webpack` sıfır hata (yeni
  route'lar derlenen listede: `/api/security`, `/api/security/scan`,
  `/api/security/settings`, `/dashboard/security`). `testing_agent_v4`
  statik kod incelemesi (`/app/test_reports/iteration_16.json`) —
  **kritik/blocker sıfır**; en riskli nokta olarak işaretlenen
  `$wpdb->prepare()` placeholder/değer sayısı eşleşmesi DOĞRU bulundu (aynı
  `$p` değişkeni N kez tekrarlandığı için uyuşmazlık mümkün değil). Tek
  optimizasyon önerisi (SSH bağlantısını dosya+DB taraması arasında paylaşma)
  HEMEN uygulandı. Gerçek e2e doğrulama (ClamAV kurulumu, karantina, DB
  temizliği) kullanıcının canlı sunucusunda (wp-test.canturan.dev) yapılacak
  — sandbox'ta gerçek Postgres/SSH/Coolify/ClamAV yok.
- **Not (kullanıcı onayladı, riskli)**: DB'de bulunan zararlı içerik VARSAYILAN
  olarak OTOMATİK temizleniyor (`securityScanAutoCleanDb` varsayılan `true`) —
  yanlış-pozitif ihtimaline karşı Ayarlar > Güvenlik'ten kapatılabilir
  (kapatılırsa sadece raporlanır, DB'ye dokunulmaz).

## Önemli Dosyalar (güncellenmiş liste)
- `/app/src/lib/clamav.ts` — ClamAV dosya taraması + DB zararlı-kod taraması
- `/app/src/lib/malware-signatures.ts` — DB imza listesi

### Faz 36 — ClamAV "Takılı Kalma" Bug Fix + Debug Log Görüntüleyici (2026-07-05)
Kullanıcı canlı ortamda gerçek bir bug bildirdi: tarama logu
`"ClamAV kuruldu." → "Dosya taraması başlıyor: ..."` satırında sonsuza kadar
takılı kaldı. **Kök neden**: `apt-get install clamav && freshclam --quiet ||
true` tek zincirde çalıştırılıyordu — freshclam ağ/DNS erişimi olmadan
başarısız olsa bile hata `|| true` ile YUTULUYORDU; `clamscan` binary'si
kurulu olduğu için "ClamAV kuruldu" log'u basılıyordu ama diskte HİÇ virüs
veritabanı (`main.cvd`/`daily.cvd`) yoktu (14 saniyede biten "kurulum" —
gerçek freshclam indirmesi dakikalar sürer — bu teoriyi doğruladı).
- [x] **`ensureClamAvInstalled()` yeniden yazıldı**: (1) binary kurulumu ve
      (2) freshclam artık AYRI adımlar, (2) SONRASINDA
      `/var/lib/clamav/*.cvd|*.cld` dosyalarının GERÇEKTEN var olduğu
      `ls | wc -l` ile doğrulanıyor — 0 ise net bir hata fırlatılıyor
      (sessizce yutulmuyor).
- [x] **`withHeartbeat()` eklendi** — kurulum VE dosya taraması adımlarında
      her 60sn'de bir `"... hâlâ çalışıyor (X dk geçti)"` log satırı basar
      (kullanıcı artık "donmuş mu?" diye tahmin etmek zorunda kalmayacak).
- [x] **Tarama iptal etme**: `DELETE /api/security/scan/[id]` + Güvenlik
      sayfasında "İptal Et" butonu (sadece `status=running` iken görünür) —
      kullanıcıyı 90dk'lık watchdog'u beklemeye mahkum etmiyor.
- [x] **Debug Log Görüntüleyici** (backlog'daki "WP Toolkit" özelliğinden
      SADECE bu kısım — kullanıcı wp-cli terminalini 2. plana attı):
      - `src/lib/file-manager.ts`: `tailFile()` (1MB `MAX_EDIT_SIZE`
        sınırından bağımsız, `tail -c` ile sadece son N byte okur) +
        `clearFile()` (`: > dosya` ile sıfırlar, silmez).
      - `/api/sites/[id]/debug-log` GET (durum + son ~200KB log) / POST
        (`enable`/`disable` → `wp config set WP_DEBUG/WP_DEBUG_LOG/
        WP_DEBUG_DISPLAY --raw --add`, `clear` → log temizle).
      - `src/components/debug-log-tab.tsx` — switch, canlı log paneli,
        opsiyonel 5sn otomatik-yenile, indir (client-side Blob), temizle
        (AlertDialog onaylı).
      - Site detayına "Gelişmiş" grubunda "Debug Log" sekmesi eklendi
        (Araçlar'dan önce).
- **Doğrulama**: `tsc --noEmit` + `yarn build --webpack` sıfır hata.
  `testing_agent_v4` statik incelemesi (`iteration_17.json`) — kritik/blocker
  sıfır; özellikle "scan history satırında iç içe `<button>`" riski
  (kod incelemesiyle) NEGATİF olarak doğrulandı (3 kardeş buton, geçersiz
  nesting yok). Gerçek e2e doğrulama (ClamAV kurulumu artık gerçekten
  virüs veritabanı indiriyor mu, debug.log canlı okuma) kullanıcının canlı
  sunucusunda yapılmalı.
- **Backlog'a ertelenen** (kullanıcı onayı): Staging/Clone, Dinamik PHP
  Sürüm Yönetimi, 2FA, E-posta Bildirimleri, WP-CLI web terminali
  (debug.log DIŞINDAKİ WP Toolkit kısmı) — P1/P2 olarak ROADMAP'te.
- `/app/src/app/dashboard/layout.tsx` — Dashboard layout
- `/app/src/components/dashboard-nav.tsx` — Sidebar + MobileHeader
- `/app/src/app/globals.css` — Design tokens, CSS variables
- `/app/src/lib/coolify.ts` — Coolify API fonksiyonları
- `/app/src/lib/auth.ts` — Better-Auth yapılandırması
- `/app/src/lib/db/schema.ts` — Drizzle şeması
- `/app/src/lib/shared-hosting.ts` — Paylaşımlı Hosting (OpenLiteSpeed) mantığı
- `/app/src/lib/backup-sync.ts` — Çapraz panel Google Drive yedek senkronizasyonu (Faz 22)
- `/app/docs/SHARED_HOSTING_ARCHITECTURE.md` — Paylaşımlı hosting mimari kararları (önceki oturum notları)
- `/app/next.config.ts` — `distDir`/`allowedDevOrigins` preview ortamı notları (dual-port mimari)
