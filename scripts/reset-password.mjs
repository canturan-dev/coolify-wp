/**
 * CoolWP Panel — Şifre Sıfırlama Scripti
 *
 * Kullanım:
 *   node scripts/reset-password.mjs <email> <yeni_sifre>
 *
 * Örnek:
 *   node scripts/reset-password.mjs admin@example.com YeniSifre123!
 */

import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { createRequire } from "node:module";

const scryptAsync = promisify(scrypt);

const [, , email, newPassword] = process.argv;

if (!email || !newPassword) {
  console.error("Kullanım: node scripts/reset-password.mjs <email> <yeni_sifre>");
  process.exit(1);
}

// better-auth'un kullandığı tam parametreler (password.node.mjs'den alındı)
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

const hash = await hashPassword(newPassword);

// DATABASE_URL'yi .env.local veya ortam değişkeninden al
const fs = await import("node:fs");
const path = await import("node:path");
const envFile = path.resolve(process.cwd(), ".env.local");

let dbUrl = process.env.DATABASE_URL;
if (!dbUrl && fs.existsSync(envFile)) {
  const content = fs.readFileSync(envFile, "utf8");
  const match = content.match(/^DATABASE_URL=(.+)$/m);
  if (match) dbUrl = match[1].trim();
}

if (!dbUrl) {
  console.log("\nDATABASE_URL bulunamadı. Aşağıdaki SQL'i elle çalıştır:\n");
  printSql(hash, email);
  process.exit(0);
}

// pg ile direkt güncelle
let pg;
try {
  const require = createRequire(import.meta.url);
  pg = require("pg");
} catch {
  console.log("\npg modülü bulunamadı. Aşağıdaki SQL'i veritabanında elle çalıştır:\n");
  printSql(hash, email);
  process.exit(0);
}

const client = new pg.Client({ connectionString: dbUrl });
await client.connect();

const res = await client.query(
  `UPDATE account SET password = $1
   WHERE "userId" = (SELECT id FROM "user" WHERE email = $2)`,
  [hash, email]
);

await client.end();

if (res.rowCount === 0) {
  console.error(`\nHata: '${email}' e-postasına sahip kullanıcı bulunamadı.`);
  process.exit(1);
}

console.log(`\n✓ '${email}' için şifre başarıyla güncellendi.`);
console.log("Artık yeni şifrenle giriş yapabilirsin.");

function printSql(hash, email) {
  console.log(`UPDATE account SET password = '${hash}'`);
  console.log(`WHERE "userId" = (SELECT id FROM "user" WHERE email = '${email}');`);
}
