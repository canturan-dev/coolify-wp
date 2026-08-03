# CoolWP All-in-One Kurulum

`docker-compose.allinone.yml` dosyasını Coolify'da **Project > New Resource >
Docker Compose** olarak import edip aşağıdaki environment değişkenlerini
Coolify'ın "Environment Variables" sekmesinden girin:

| Değişken                     | Açıklama                                                              | Örnek / Nereden alınır                          |
|-------------------------------|------------------------------------------------------------------------|--------------------------------------------------|
| `POSTGRES_PASSWORD`           | Panelin kendi DB şifresi                                              | Rastgele güçlü şifre üretin                       |
| `BETTER_AUTH_SECRET`          | Auth imzalama anahtarı                                                | `openssl rand -base64 32`                         |
| `PANEL_URL`                   | Panelin erişileceği URL                                                | `https://panel.alaniniz.com`                      |
| `PMA_URL`                     | phpMyAdmin'in erişileceği URL                                          | `https://pma.alaniniz.com`                        |
| `MYSQL_ROOT_PASSWORD`         | Shared MySQL root şifresi                                              | Rastgele güçlü şifre üretin                       |
| `MYSQL_USER` / `MYSQL_PASSWORD` | WordPress siteleri için DB kullanıcısı                               | Örn. `coolwp_wp` / rastgele şifre                 |
| `REDIS_PASSWORD`              | Shared Redis şifresi                                                   | Rastgele güçlü şifre üretin                       |
| `COOLIFY_API_URL`             | Coolify API adresi                                                    | `https://coolify-sunucu-adresiniz/api/v1`         |
| `COOLIFY_API_TOKEN`           | Coolify API token                                                      | Coolify UI > Keys & Tokens > API Tokens           |
| `COOLIFY_SERVER_SSH_HOST`     | Coolify sunucunuzun (bu sunucunun) IP'si                              | Coolify UI > Servers                              |
| `COOLIFY_SERVER_SSH_PORT`     | SSH portu                                                              | Genelde `22`                                      |
| `COOLIFY_SERVER_SSH_USER`     | SSH kullanıcısı                                                        | Genelde `root`                                    |
| `COOLIFY_SERVER_SSH_PASSWORD` | SSH şifresi (veya panelde Ayarlar'dan private key girilebilir)         | Sunucunuzun SSH şifresi                           |

## Deploy sonrası adımlar

1. Coolify UI'da bu kaynağın **app** servisine `PANEL_URL` ile aynı domain'i,
   **phpmyadmin** servisine `PMA_URL` ile aynı domain'i atayın.
2. `openlitespeed` servisine **hiçbir domain atamayın** — WordPress site
   domain'leri panel arayüzünden otomatik eklenecek.
3. Panel URL'ine gidip `/setup` üzerinden ilk admin hesabınızı oluşturun.
4. Panelde **Ayarlar > Coolify** sekmesine yukarıdaki Coolify API/SSH
   bilgilerini girin (panel kendi çalıştığı sunucuyu yönetecek).
5. **Ayarlar > Paylaşımlı Hosting** sayfasından bu compose kaynağının Coolify
   servis UUID'sini (Coolify UI'daki kaynak URL'sinde görünür) girip "Bağlan"
   deyin. Panel `openlitespeed` container'ını otomatik bulup kaydedecek.
6. Artık Siteler sayfasından "Yeni Site" oluştururken **Paylaşımlı Container**
   modunu seçebilir, ya da mevcut bir "Coolify (ayrı container)" modundaki
   siteyi **"Paylaşımlı Container'a Taşı"** ile buraya taşıyabilirsiniz.

## Önemli

- Bu stack'i **ayrı bir Coolify projesinde test edin** — mevcut canlı
  sitelerinize dokunmaz, sadece siz "taşı" dediğinizde o spesifik site
  taşınır (eski container silinmez, sadece durdurulur — geri alınabilir).
- phpMyAdmin internet üzerinden erişilebilir olacağından, mutlaka güçlü bir
  MySQL şifresi kullanın. Ekstra güvenlik için Coolify'ın domain ayarlarından
  bu servise IP kısıtlaması veya temel kimlik doğrulama eklemeniz önerilir.
