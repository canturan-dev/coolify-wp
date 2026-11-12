export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getConfig } from "@/lib/config";
import { siteDbName } from "@/lib/ssh";
import { requireAuth, requirePermission, roleAtLeast, HttpError } from "@/lib/rbac";

/** GET /api/sites/[id]/database — site veritabanı bilgileri */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  const cfg = await getConfig();

  return NextResponse.json({
    dbName: site.dbName || siteDbName(site.domain),
    dbUser: cfg.mysqlUser || null,
    // Paylaşımlı MySQL şifresi TÜM sitelerin DB'lerine erişim verir — salt-okunur
    // (viewer) rolüne gösterilmez.
    dbPassword: roleAtLeast(ctx.role, "operator") ? cfg.mysqlPassword || null : null,
    dbHost: "mysql",
  });
}
