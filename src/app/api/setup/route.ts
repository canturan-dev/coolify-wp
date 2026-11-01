export const dynamic = 'force-dynamic';

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  // Zaten kullanıcı varsa kapat
  const existing = await db.select({ id: user.id }).from(user).limit(1);
  if (existing.length > 0) {
    return NextResponse.json({ error: "Kurulum zaten tamamlandı." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const { name, email, password } = body as { name: string; email: string; password: string };

  if (!name || !email || typeof password !== "string" || password.length < 8) {
    return NextResponse.json({ error: "Geçersiz veri" }, { status: 400 });
  }

  let result;
  try {
    result = await auth.api.signUpEmail({
      body: { name, email, password },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Kullanıcı oluşturulamadı" }, { status: 400 });
  }

  if (!result || !result.user) {
    return NextResponse.json({ error: "Kullanıcı oluşturulamadı" }, { status: 500 });
  }

  // Kurulumda oluşturulan ilk kullanıcı admin olmalı — şemadaki varsayılan rol
  // "operator" olduğu için aksi halde hiç admin olmayan bir panel oluşurdu
  // (kullanıcı/ayar yönetimi tamamen erişilemez kalırdı).
  await db.update(user).set({ role: "admin", updatedAt: new Date() }).where(eq(user.id, result.user.id));

  return NextResponse.json({ ok: true });
}
