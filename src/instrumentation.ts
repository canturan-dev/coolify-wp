export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { db } = await import("@/lib/db");
    const { sql } = await import("drizzle-orm");

    // Docker Compose'da "db" servisi container olarak başlasa da Postgres'in
    // bağlantı kabul etmesi birkaç saniye sürebilir (depends_on sadece container
    // sırasını garanti eder, hazır olmayı değil). İlk migration denemesinden
    // önce basit bir bağlantı kontrolü ile bekleniyor.
    let dbReady = false;
    for (let i = 0; i < 15; i++) {
      try {
        await db.execute(sql`SELECT 1`);
        dbReady = true;
        break;
      } catch {
        console.log(`[migrate] Veritabanı henüz hazır değil, tekrar deneniyor (${i + 1}/15)...`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    if (!dbReady) {
      // Sadece migration atlanır — eskiden burada `return` edildiği için cron
      // job'ları (otomatik yedek, monitor, güvenlik taraması) da HİÇ kayıt
      // edilmiyordu ve DB sonradan hazır olsa bile süreç yeniden başlatılana
      // kadar otomatik yedek alınmıyordu.
      console.error("[migrate] Veritabanına 30 saniye içinde bağlanılamadı, migration adımları atlanıyor.");
    }

    // DB migration — TÜM şema değişiklikleri artık drizzle/*.sql migration
    // dosyalarında (0000, 0001, 0002...) resmi olarak takip ediliyor. Faz 34'e
    // kadar burada ayrıca ~60 satırlık ad-hoc "ALTER TABLE ... ADD COLUMN IF
    // NOT EXISTS" bloğu vardı (activity_log, user.role, domain takibi,
    // backup.logs/importedFromDrive vb. resmi migration'a hiç girmemişti) —
    // hepsi drizzle-kit generate ile 0002_faz34_activity_role_domain_tracking.sql
    // migration'ına taşındı (IF NOT EXISTS korumalı, canlıda zaten var olan
    // kolonlarla çakışmaz). Yeni bir tablo/kolon eklerken artık BURAYA değil,
    // schema.ts'e ekleyip `npx drizzle-kit generate` çalıştırın.
    if (dbReady) try {
      const { migrate } = await import("drizzle-orm/postgres-js/migrator");
      const path = await import("path");
      const migrationsFolder = path.join(process.cwd(), "drizzle");
      console.log("[migrate] Running database migrations...");
      await migrate(db, { migrationsFolder });
      console.log("[migrate] Migrations complete.");
    } catch (err: unknown) {
      const cause = (err as { cause?: { code?: string } })?.cause;
      if (cause?.code === "42P07") {
        console.log("[migrate] Tables already exist, skipping.");
      } else {
        console.error("[migrate] Migration failed:", err);
      }
    }

    // Preview ortamında API istekleri için 8001 portunda ikinci bir Next.js
    // süreci de çalışıyor (bkz next.config.ts notu). Cron job'ların (yedek,
    // monitor) iki süreçte birden tetiklenip duplicate çalışmaması için
    // sadece "ana" süreçte (DISABLE_CRON set edilmemiş) kayıt ediliyor.
    if (process.env.DISABLE_CRON !== "true") {
      const { registerCronJobs } = await import("@/lib/cron");
      registerCronJobs();
    }
  }
}
