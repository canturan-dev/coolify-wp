export const dynamic = 'force-dynamic';

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  // Zaten kullanıcı varsa kapat
  const existing = await db.select({ id: user.id }).from(user).limit(1);
  if (existing.length > 0) {
    return NextResponse.json({ error: "Kurulum zaten tamamlandı." }, { status: 403 });
  }

  const body = await req.json();
  const { name, email, password } = body as { name: string; email: string; password: string };

  if (!name || !email || !password || password.length < 8) {
    return NextResponse.json({ error: "Geçersiz veri" }, { status: 400 });
  }

  const result = await auth.api.signUpEmail({
    body: { name, email, password },
  });

  if (!result || result.user === null) {
    return NextResponse.json({ error: "Kullanıcı oluşturulamadı" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
