export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, HttpError } from "@/lib/rbac";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getSslCertInfo } from "@/lib/ssl-cert";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    const { id } = await params;
    const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
    if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });
    const info = await getSslCertInfo(site.domain);
    return NextResponse.json(info);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
