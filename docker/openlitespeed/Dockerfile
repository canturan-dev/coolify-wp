# OpenLiteSpeed: resmi imaj + sistem paketi guncellemesi.
#
# Resmi 1.8.5-lsphp83 etiketi Mart 2026'dan beri yeniden derlenmedi; icindeki
# Ubuntu paketleri (php, openssl, apt, brotli...) eski kaliyor ve zafiyet
# taramasinda yuzlerce duzeltilebilir bulgu olarak gorunuyor. Burada her
# build'de guncellenir; OpenLiteSpeed surumu ve PHP hatti (lsphp83) aynidir.
#
# reCAPTCHA yardimci programi (_recaptcha, Go ile derlenmis) kaldirilir: panel
# bu ozelligi yapilandirmiyor ve dosya en yeni resmi imajda bile eski Go
# surumuyle derlenmis oldugu icin kalan tum bulgularin kaynagi.
FROM litespeedtech/openlitespeed:1.8.5-lsphp83

RUN apt-get update \
 && apt-get upgrade -y \
 && rm -rf /var/lib/apt/lists/* \
 && rm -f /usr/local/lsws/lsrecaptcha/_recaptcha

# Canlilik kontrolu: 80 portu HERHANGI bir HTTP yaniti veriyorsa (404/500/301
# dahil) saglikli sayilir; yalnizca baglanti kurulamazsa veya yanit gelmezse
# basarisiz olur. -f ve -L bilerek YOK (durum kodu onemsenmez, yonlendirme
# izlenmez). Host basligi 127.0.0.1 oldugu icin istek site domainlerine degil
# varsayilan "localhost" vhost'una duser (bos docroot -> 404, yine saglikli).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -s -o /dev/null --noproxy '*' --max-time 4 http://127.0.0.1:80/ || exit 1
