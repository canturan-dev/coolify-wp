export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { setupSharedMysqlDatabase, siteDbName } from "@/lib/ssh";
import { getConfig } from "@/lib/config";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/sites/[id]/repair-db
 * Shared MySQL senaryosunda mariadwp kullanıcısına DB GRANT'ı yeniden verir.
 * Access denied hatalarını düzeltmek için kullanılır.
 */
export async function POST(_req: Request, { params }: Ctx) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;

  // BUG (Faz 27'de düzeltildi): burada SADECE process.env.SHARED_MYSQL_CONTAINER
  // kontrol ediliyordu — ama bu değer genelde .env'e değil, Ayarlar sayfası
  // üzerinden DB'ye (app_settings) kaydediliyor. Diğer tüm shared-mysql
  // fonksiyonları (bkz. ssh.ts) `cfg.mysqlContainer || process.env...` şeklinde
  // ikisini de kontrol ediyor — bu route SADECE env kontrol ettiği için DB'den
  // yapılandırılmış kurulumlarda buton HER ZAMAN "yapılandırılmamış" hatası
  // verip HİÇBİR ŞEY yapmıyordu.
  const cfg = await getConfig();
  if (!cfg.mysqlContainer && !process.env.SHARED_MYSQL_CONTAINER) {
    return NextResponse.json({ error: "Shared MySQL yapılandırılmamış (Ayarlar > Paylaşımlı Hosting)" }, { status: 400 });
  }

  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  // dbName kayıtlı değilse domain'den türet
  const dbName = site.dbName ?? siteDbName(site.domain);

  // dbName'i kaydet (yoksa)
  if (!site.dbName) {
    await db.update(wpSite).set({ dbName }).where(eq(wpSite.id, id));
  }

  const coolifyServerIp = cfg.sshHost || process.env.COOLIFY_SERVER_SSH_HOST || "localhost";

  try {
    await setupSharedMysqlDatabase(coolifyServerIp, dbName);
    await logActivity({ ctx, action: "site.database.repair", targetType: "site", targetId: id, targetLabel: site.domain });
    return NextResponse.json({ ok: true, message: `${dbName} için DB izinleri yenilendi` });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
