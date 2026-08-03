export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { securityScan, wpSite } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

export async function GET() {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const sites = await db
    .select({ id: wpSite.id, name: wpSite.name, domain: wpSite.domain })
    .from(wpSite);

  const scans = await db
    .select({
      id: securityScan.id,
      siteId: securityScan.siteId,
      siteName: wpSite.name,
      siteDomain: wpSite.domain,
      status: securityScan.status,
      triggeredBy: securityScan.triggeredBy,
      filesScanned: securityScan.filesScanned,
      threatsFound: securityScan.threatsFound,
      threatsQuarantined: securityScan.threatsQuarantined,
      dbThreatsFound: securityScan.dbThreatsFound,
      dbThreatsCleaned: securityScan.dbThreatsCleaned,
      findings: securityScan.findings,
      logs: securityScan.logs,
      errorMessage: securityScan.errorMessage,
      createdAt: securityScan.createdAt,
      completedAt: securityScan.completedAt,
    })
    .from(securityScan)
    .leftJoin(wpSite, eq(securityScan.siteId, wpSite.id))
    .orderBy(desc(securityScan.createdAt))
    .limit(100);

  return NextResponse.json({ sites, scans });
}
