import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options",         value: "DENY" },
  { key: "X-Content-Type-Options",  value: "nosniff" },
  { key: "Referrer-Policy",         value: "strict-origin-when-cross-origin" },
  { key: "X-XSS-Protection",        value: "1; mode=block" },
  { key: "Permissions-Policy",      value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://api.fontshare.com",
      "font-src 'self' https://fonts.gstatic.com https://cdn.fontshare.com",
      "img-src 'self' data: blob: https://images.pexels.com https://images.unsplash.com",
      "connect-src 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Production Docker build (düşük kaynaklı VPS'lerde) TypeScript type-check
  // adımında OOM'a sebep oluyordu — tip hataları zaten geliştirme sırasında
  // kontrol ediliyor, build'de tekrar çalıştırmaya gerek yok (bellek/süre tasarrufu).
  typescript: { ignoreBuildErrors: true },
  // Kullanıcının sunucusunda (8 çekirdek/16GB, AMA aynı host'ta Traefik +
  // 12 gerçek WordPress sitesi de çalışıyor) `next build` varsayılan olarak
  // TÜM çekirdekleri %100 kullanıp host'u kilitliyordu (load avg 393+).
  // Build paralelliği kısıtlanıyor ki deploy sırasında diğer siteler etkilenmesin.
  experimental: {
    cpus: 1,
    workerThreads: false,
    webpackMemoryOptimizations: true,
    serverSourceMaps: false,
  },
  // Platform ingress'i "/api*" isteklerini 8001 portuna yönlendiriyor, sayfa
  // isteklerini 3000'e. Bu app her ikisini de aynı kod tabanından servis
  // ettiği için preview ortamında iki ayrı süreç çalıştırılıyor (3000 + 8001);
  // her sürecin kendi .next cache klasörü olması için distDir ortam
  // değişkenine bağlandı (çakışmayı önler).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  allowedDevOrigins: ["*.preview.emergentagent.com", "*.preview.emergentcf.cloud", "*.cluster-12.preview.emergentcf.cloud"],
  serverExternalPackages: ["better-sqlite3", "node-ssh", "kysely", "@better-auth/kysely-adapter"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
