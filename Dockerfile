FROM node:22-alpine AS base

# Bağımlılık aşaması
FROM base AS deps
RUN apk add --no-cache libc6-compat openssh-client
WORKDIR /app
COPY package*.json ./
RUN npm install

# Build aşaması
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NODE_OPTIONS="--max-old-space-size=4096"
RUN npm run build
RUN npx drizzle-kit generate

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

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]
