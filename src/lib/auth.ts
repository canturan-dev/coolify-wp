import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5,
    },
  },
  // Brute-force koruması: 5 başarısız denemeden sonra 15 dakika kilit
  rateLimit: {
    enabled: true,
    window: 15 * 60,  // 15 dakika
    max: 5,           // pencerede max 5 başarısız giriş
  },
  trustedOrigins: [
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    "http://localhost:3000",
    "http://localhost:3001",
    // Emergent önizleme ortamı: platform farklı preview domain alias'ları
    // kullanabildiği için wildcard ile her ikisi de güvenilir kabul ediliyor.
    "https://doc-audit-8.preview.emergentagent.com",
    "https://*.preview.emergentcf.cloud",
  ],
});

export type Session = typeof auth.$Infer.Session;
