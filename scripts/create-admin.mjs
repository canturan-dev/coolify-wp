/**
 * İlk admin kullanıcısını oluşturur.
 * Kullanım: node scripts/create-admin.mjs
 */
import { createClient } from "@libsql/client";
import { createHash, randomBytes } from "crypto";
import readline from "readline";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((r) => rl.question(q, r));

const client = createClient({ url: process.env.DATABASE_URL ?? "file:./data/coolwp.db" });

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = createHash("sha256").update(salt + password).digest("hex");
  return `${salt}:${hash}`;
}

async function main() {
  console.log("\n🚀 CoolWP Panel — Admin Kullanıcı Oluştur\n");

  const name = await ask("Ad Soyad: ");
  const email = await ask("E-posta: ");
  const password = await ask("Şifre (min 8 karakter): ");

  if (password.length < 8) {
    console.error("❌ Şifre en az 8 karakter olmalıdır.");
    process.exit(1);
  }

  const id = randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  const hashedPassword = await hashPassword(password);

  await client.execute({
    sql: `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [id, name, email, 1, now, now],
  });

  await client.execute({
    sql: `INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [randomBytes(16).toString("hex"), id, "credential", id, hashedPassword, now, now],
  });

  console.log(`\n✅ Admin kullanıcısı oluşturuldu: ${email}`);
  rl.close();
  client.close();
}

main().catch(console.error);
