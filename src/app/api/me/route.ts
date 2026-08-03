export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, HttpError } from "@/lib/rbac";

/** Client için: mevcut kullanıcı + rolü (UI gating amaçlı). */
export async function GET() {
  try {
    const ctx = await requireAuth();
    return NextResponse.json({ userId: ctx.userId, email: ctx.email, role: ctx.role });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
