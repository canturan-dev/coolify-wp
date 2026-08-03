export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getConfig } from "@/lib/config";
import { getHostingStackInfo } from "@/lib/shared-hosting";
import { siteDbName } from "@/lib/ssh";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

/** GET /api/sites/[id]/database — site veritabanı bilgileri + phpMyAdmin erişimi */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  const [cfg, stack] = await Promise.all([getConfig(), getHostingStackInfo()]);

  return NextResponse.json({
    dbName: site.dbName || siteDbName(site.domain),
    dbUser: cfg.mysqlUser || null,
    dbPassword: cfg.mysqlPassword || null,
    dbHost: "mysql",
    pmaUrl: stack?.pmaDomain ? `https://${stack.pmaDomain}` : null,
  });
}
