# CoolWP Panel — Test Credentials

## GÜNCEL DURUM (bu fork, 2026-07 itibarıyla): `.env` YOK, sandbox app'i ÇALIŞTIRAMIYOR
Bu fork'ta `/app/.env` KASITLI olarak yok (kullanıcı talebi — önceki bölümdeki
"live DB'ye bağlı preview" notları artık GEÇERSİZ/eski, farklı bir fork'a ait).
Bu sandbox'ta Postgres/Docker/SSH hedef sunucusu da yok — `supervisorctl status`
backend/frontend'i FATAL gösterir, bu BEKLENEN bir durumdur, düzeltilmeye
çalışılmamalı. Kullanıcı kodu GitHub üzerinden kendi canlı sunucusuna
(wp-test.canturan.dev) manuel deploy ediyor ve orada test ediyor.

## DomScan API Key (Faz 21 — Domain Takibi özelliği, kullanıcı tarafından paylaşıldı)
`dsk_13b76d884e48cc4285714ddb0eb9402aab8128428e58d457968bf6610c3f443f`
- domscan.net WHOIS API — gerçek key, `curl` ile test edildi (çalışıyor).
- Kullanıcı canlı sunucusunda Ayarlar > Domain Takibi sekmesine bu key'i
  girip kaydetmeli (bu sandbox'ta kaydedilemedi — DB yok).
- Ücretsiz plan: ayda 10.000 kredi, WHOIS sorgusu başına 2 kredi.

---


2026-06-30 itibarıyla bu preview ortamı, kullanıcının kendi canlı Coolify
sunucusuna ve canlı PostgreSQL veritabanına (49.12.45.198:5448) bağlanacak
şekilde yapılandırıldı (bkz. `/app/.env`). Yani burada görülen 12 site,
gerçek müşteri WordPress siteleridir — testler dikkatli yapılmalı, yıkıcı
aksiyonlar (site sil, gerçek "Paylaşımlı Container'a Taşı" tetikleme) kullanıcı
onayı olmadan ÇALIŞTIRILMAMALI.

## Uygulama Admin Hesabı (Canlı DB — wp-test.canturan.dev)
Email: info@canturan.dev
Şifre: Kanxpc192955*
(2026-07-06 itibarıyla bu oturumda canlı siteye bu bilgilerle giriş yapılıp
tüm sayfalar gezildi, çalıştığı doğrulandı — bkz. PRD.md Faz 27.)

## RBAC (Faz 16'da eklendi — 2026-07-02)
Kullanıcı rolleri: `admin` / `operator` / `viewer`
- İlk kullanıcı (en eski createdAt olan) ilk deploy'da otomatik `admin` yapılır
  (instrumentation.ts idempotent update). Diğer tüm mevcut kullanıcılar
  varsayılan `operator` rolüyle gelir. Rolleri kullanıcı Ayarlar > Kullanıcılar
  sekmesinden değiştirebilir.
- Adminden başkası: yeni kullanıcı oluşturamaz, kullanıcı silemez, rol değiştiremez,
  bildirim yapılandırmasını değiştiremez, ayarları değiştiremez.
- Son admin rolü elle değiştirilemez (API 400 döner).

## Veritabanı (artık canlı, preview'dan erişilebilir dış URL)
DATABASE_URL: postgres://postgres:FVDRNT7nwAFg3ce1Lpd46R4UALfsyXy4418l8CAOj1Hncd54ns44g5Kla62oFsBC@49.12.45.198:5448/postgres

## Diğer canlı entegrasyon bilgileri
/app/.env dosyasında: COOLIFY_API_URL, COOLIFY_API_TOKEN, COOLIFY_SERVER_SSH_*,
SHARED_MYSQL_*, SHARED_REDIS_*, GOOGLE_CLIENT_ID/SECRET — hepsi kullanıcının
gerçek production değerleri.

## Mimari notu (preview ortamı için)
Next.js tek bir app olarak hem sayfaları hem /api rotalarını serve ediyor.
Platform ingress'i sayfaları 3000'e, /api'yi 8001'e yönlendirdiği için bu
preview ortamında AYNI standalone build (`yarn build` → `.next/standalone`)
2 ayrı `node server.js` sürecinde nohup ile çalıştırılıyor (PORT=3000 ve
PORT=8001, HOSTNAME=0.0.0.0). ÖNEMLİ: bu artık `next dev` DEĞİL — bellek
sorunları yüzünden production build'e geçildi. Kod değişikliği sonrası:
  1. `cd /app && yarn build`
  2. `cp -r public .next/standalone/public && cp -r .next/static .next/standalone/.next/static`
  3. Eski `node server.js` süreçlerini `kill -9 <pid>` ile durdur (pkill bazen
     çalışmıyor, `ps aux | grep server.js` ile PID bulup öldür)
  4. `cd /app/.next/standalone && nohup env PORT=3000 HOSTNAME=0.0.0.0 node server.js > /tmp/nextjs.log 2>&1 &`
     ve aynısı `PORT=8001` ile (log: `/tmp/nextjs-api.log`)
Loglar: `/tmp/nextjs.log` (sayfalar), `/tmp/nextjs-api.log` (api).

## Kullanıcının GERÇEK canlı deploy'u (bu preview'dan AYRI)
Kullanıcı `docker-compose.allinone.yml`'i https://wp-test.canturan.dev adresinde
BAĞIMSIZ bir Coolify Application olarak deploy etti (Proje: "OpenWP" >
"openwp-test", UUID: `op03h7tscir134zk40rsjej4`, build_pack: dockercompose).
Bu preview ortamındaki DB (12 gerçek site, yukarıdaki DATABASE_URL) ile
wp-test.canturan.dev'in kendi DB'si FARKLI — kullanıcı gerçek testlerini
wp-test.canturan.dev üzerinde kendi hesabıyla yapıyor, hataları buraya iletiyor.
Coolify API/SSH bilgileri (COOLIFY_API_URL/TOKEN, SSH host 49.12.45.198) HER
İKİ ortam için de AYNI gerçek production değerleri — yani bu preview'dan
yapılacak herhangi bir Coolify API PATCH/redeploy işlemi kullanıcının GERÇEK
wp-test.canturan.dev deploy'unu da etkiler. Site oluşturma/hosting-stack
bağlama gibi YIKICI/redeploy tetikleyen aksiyonlar kullanıcı onayı olmadan
buradan ÇALIŞTIRILMAMALI.
