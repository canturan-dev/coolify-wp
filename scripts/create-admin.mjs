/**
 * İlk admin kullanıcısını oluşturur.
 * Kullanım: DATABASE_URL=postgres://... node scripts/create-admin.mjs
 *
 * NOT: Bu script eskiden SQLite (@libsql/client — projede kurulu bile değil)
 * ve better-auth'un doğrulayamadığı sha256 hash kullanıyordu; ayrıca `role`
 * yazmadığı için kullanıcı varsayılan "operator" olarak oluşuyordu. Artık
 * Postgres (`postgres` paketi) + better-auth'un scrypt formatı + role=admin.
 */
import postgres from "postgres";
import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import readline from "readline";

const scryptAsync = promisify(scrypt);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((r) => rl.question(q, r));

// better-auth'un kullandığı tam parametreler (@better-auth/utils/password)
const config = { N: 16384, r: 16, p: 1, dkLen: 64 };

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scryptAsync(
    password.normalize("NFKC"),
    salt,
    config.dkLen,
    { N: config.N, r: config.r, p: config.p, maxmem: 128 * config.N * config.r * 2 }
  );
  return `${salt}:${key.toString("hex")}`;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("❌ DATABASE_URL ortam değişkeni gerekli.");
    process.exit(1);
  }
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });

  try {
    console.log("\n🚀 CoolWP Panel — Admin Kullanıcı Oluştur\n");

    const name = (await ask("Ad Soyad: ")).trim();
    const email = (await ask("E-posta: ")).trim().toLowerCase();
    const password = await ask("Şifre (min 8 karakter): ");

    if (password.length < 8) {
      console.error("❌ Şifre en az 8 karakter olmalıdır.");
      process.exitCode = 1;
      return;
    }

    const id = randomBytes(16).toString("hex");
    const now = new Date();
    const hashedPassword = await hashPassword(password);

    await sql.begin(async (tx) => {
      await tx`
        INSERT INTO "user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt")
        VALUES (${id}, ${name}, ${email}, ${true}, ${"admin"}, ${now}, ${now})
      `;
      await tx`
        INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
        VALUES (${randomBytes(16).toString("hex")}, ${id}, ${"credential"}, ${id}, ${hashedPassword}, ${now}, ${now})
      `;
    });

    console.log(`\n✅ Admin kullanıcısı oluşturuldu: ${email}`);
  } finally {
    rl.close();
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
