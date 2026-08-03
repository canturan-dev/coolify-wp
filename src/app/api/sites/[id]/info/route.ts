export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { runWpCliForSite } from "@/lib/site-wp-cli";
import { cacheGet, cacheSet, TTL } from "@/lib/cache";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

interface WpCoreInfo {
  wp_version: string;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });
  if (!site.coolifyServiceId)
    return NextResponse.json({ error: "Coolify servis ID yok" }, { status: 400 });

  const cacheKey = `${id}:info`;
  const cached = cacheGet<object>(cacheKey);
  if (cached) return NextResponse.json(cached);

  const [userCountResult, pluginCountResult, versionRaw] = await Promise.allSettled([
    runWpCliForSite(site, ["user", "list", "--format=count"]),
    runWpCliForSite(site, ["plugin", "list", "--format=count"]),
    runWpCliForSite(site, ["core", "version"]),
  ]);

  const data = {
    domain: site.domain,
    name: site.name,
    status: site.status,
    phpVersion: site.phpVersion,
    wpVersion:
      versionRaw.status === "fulfilled"
        ? versionRaw.value.stdout.trim() || null
        : null,
    userCount:
      userCountResult.status === "fulfilled"
        ? parseInt(userCountResult.value.stdout.trim()) || 0
        : 0,
    pluginCount:
      pluginCountResult.status === "fulfilled"
        ? parseInt(pluginCountResult.value.stdout.trim()) || 0
        : 0,
  };

  cacheSet(cacheKey, data, TTL.INFO);
  return NextResponse.json(data);
}
