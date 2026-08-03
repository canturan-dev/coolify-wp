export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError, type Role } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

export async function GET() {
  try {
    await requireAuth();
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const users = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
      createdAt: user.createdAt,
    })
    .from(user)
    .orderBy(desc(user.createdAt));

  return NextResponse.json(users);
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "user.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { name, email, password, role } = await req.json() as {
    name: string; email: string; password: string; role?: Role;
  };

  if (!name || !email || !password || password.length < 8) {
    return NextResponse.json({ error: "Geçersiz veri. Şifre en az 8 karakter olmalı." }, { status: 400 });
  }
  const newRole: Role = role === "admin" || role === "viewer" ? role : "operator";

  try {
    const appUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
    const res = await fetch(`${appUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await res.json() as { user?: { id: string }; error?: string };
    if (!res.ok) throw new Error(data.error ?? "Kullanıcı oluşturulamadı");

    // Rol'ü ayarla (varsayılan "operator" — admin farklı bir rol istediyse override)
    if (data.user?.id && newRole !== "operator") {
      await db.update(user).set({ role: newRole, updatedAt: new Date() }).where(eq(user.id, data.user.id));
    }

    await logActivity({
      ctx, action: "user.create", targetType: "user",
      targetId: data.user?.id, targetLabel: email, status: "success",
      details: `role=${newRole}`,
    });
    return NextResponse.json({ ok: true, userId: data.user?.id });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Hata" }, { status: 500 });
  }
}
