export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, HttpError } from "@/lib/rbac";
import { getRecentActivity } from "@/lib/activity";

export async function GET(req: Request) {
  try {
    await requireAuth();
    const { searchParams } = new URL(req.url);
    // Negatif/0 değer (örn. ?limit=-5) Postgres'te "LIMIT must not be negative" → 500 veriyordu
    const limit = Math.max(1, Math.min(500, parseInt(searchParams.get("limit") ?? "100", 10) || 100));
    const rows = await getRecentActivity(limit);
    return NextResponse.json(rows);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
