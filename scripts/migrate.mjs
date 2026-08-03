import postgres from "postgres";
import { readdir, readFile } from "fs/promises";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = join(__dirname, "../drizzle");

const client = postgres(process.env.DATABASE_URL, { max: 1 });

console.log("[migrate] Running database migrations...");

// Create migrations tracking table if it doesn't exist
await client`
  CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
    id SERIAL PRIMARY KEY,
    hash TEXT NOT NULL,
    created_at BIGINT
  )
`;

// Get already applied migrations
const applied = await client`SELECT hash FROM "__drizzle_migrations"`;
const appliedSet = new Set(applied.map((r) => r.hash));

// Read and sort SQL files
const files = (await readdir(migrationsFolder))
  .filter((f) => f.endsWith(".sql"))
  .sort();

for (const file of files) {
  if (appliedSet.has(file)) continue;
  const sql = await readFile(join(migrationsFolder, file), "utf8");
  console.log(`[migrate] Applying: ${file}`);
  // Split on drizzle-kit statement delimiter and run each statement
  const statements = sql.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
  for (const statement of statements) {
    await client.unsafe(statement);
  }
  await client`INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (${file}, ${Date.now()})`;
}

console.log("[migrate] Migrations complete.");
await client.end();
