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
