export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, HttpError } from "@/lib/rbac";
import { getServerMetrics } from "@/lib/server-metrics";

export async function GET() {
  try {
    await requireAuth();
    const metrics = await getServerMetrics();
    return NextResponse.json(metrics);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
