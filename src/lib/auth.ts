import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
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
  // Herkese açık kayıt kapalı: /api/auth/* proxy'de public olduğu için aksi halde
  // herkes HTTP ile sign-up yapıp "operator" yetkili hesap açabiliyordu. Kullanıcılar
  // yalnızca sunucu içinden (setup ve admin'in /api/users çağrısı → auth.api.signUpEmail,
  // `request` olmadan) oluşturulur. disableSignUp bunları da engellediği için kullanılmıyor.
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-up/email" && ctx.request) {
        throw new APIError("FORBIDDEN", { message: "Kayıt kapalı" });
      }
    }),
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5,
    },
  },
  // Brute-force koruması: IP başına 15 dakikada en fazla 5 giriş denemesi.
  // ÖNEMLİ: better-auth'ta global `window`/`max` TÜM /api/auth/* uçlarına (IP+path
  // başına) uygulanır — önceden 15dk/5 global ayar, client'ın `get-session`
  // çağrılarını da 5 istekten sonra 429 ile kilitliyordu; sign-in ise better-auth'un
  // kendi özel kuralıyla (10sn/3) değerlendiriliyordu, yani amaçlanan kilit hiç
  // uygulanmıyordu. Sıkı limit artık sadece sign-in ucuna customRules ile veriliyor.
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/*": { window: 15 * 60, max: 5 },
    },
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
