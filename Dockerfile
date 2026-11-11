FROM node:22-alpine AS base

# Bağımlılık aşaması
FROM base AS deps
RUN apk add --no-cache libc6-compat openssh-client
WORKDIR /app
COPY package*.json ./
# `npm ci`: package-lock.json'a birebir uyar (her deploy'da bağımlılık çözümlemesi
# yapmaz). Cache mount sayesinde paketler her build'de yeniden indirilmez.
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# Build aşaması
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Build, 12 WordPress sitesiyle AYNI host'ta çalışıyor ve Coolify'ın Resource
# Limits ayarı build aşamasına UYGULANMIYOR. 4096MB heap host'u swap'e sokup
# kilitliyordu → heap 2048MB ile sınırlı, `nice -n 19` ile de CPU önceliği
# sitelere bırakılıyor (build biraz uzar ama siteler yanıt vermeye devam eder).
ENV NODE_OPTIONS="--max-old-space-size=2048"
RUN nice -n 19 npm run build
# NOT: `drizzle-kit generate` buradan kaldırıldı — migration'lar zaten repoda
# (drizzle/*.sql); build sırasında yeni migration üretmek gereksiz ve riskliydi.

# Production aşaması
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle

# Yedeklerin kalıcı olarak tutulacağı dizin (docker-compose.allinone.yml'de
# "coolwp-backups" volume'u buraya mount edilir). Volume ilk oluşturulduğunda
# Docker, mount noktasının içeriğini/sahipliğini image'daki mevcut dizinden
# kopyalar — bu yüzden nextjs (uid 1001) yazabilsin diye burada chown gerekli,
# aksi halde ilk yazma denemesi root sahipliği yüzünden EACCES ile başarısız olur.
RUN mkdir -p /app/data/backups && chown -R nextjs:nodejs /app/data

# Guvenlik: sistem paketleri guncellenir; calisma aninda gerekmeyen npm/corepack/yarn imajdan cikarilir
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Canlilik kontrolu: surec HTTP'ye yanit veriyorsa (durum kodu ne olursa olsun)
# saglikli sayilir; yonlendirme izlenmez. Imajda npm/curl yok, bu yuzden node
# kullanilir. start-period 90s: acilista DB beklenir ve migration calisir.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/',{redirect:'manual'}).then(()=>process.exit(0)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
