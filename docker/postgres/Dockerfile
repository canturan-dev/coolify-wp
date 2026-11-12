# gosu: resmi imajlardaki gosu eski Go (1.24.6) ile derlenmis; ayni surum
# (1.20) guncel Go ile kaynaktan derlenir. Davranis ayni, yalniz Go stdlib yeni.
FROM golang:1.27-alpine AS gosu
ARG GOSU_VERSION=1.20
RUN apk add --no-cache git \
 && git clone --depth 1 --branch "$GOSU_VERSION" https://github.com/tianon/gosu.git /src \
 && cd /src && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /gosu . \
 && /gosu --version

FROM postgres:16-alpine
# Sistem paketlerinin guvenlik yamalari her build'de alinir.
RUN apk upgrade --no-cache
COPY --from=gosu /gosu /usr/local/bin/gosu
RUN gosu nobody true
