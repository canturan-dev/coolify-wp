export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { user, account } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireAuth, requirePermission, HttpError, type Role } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "user.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  if (ctx.userId === id) {
    return NextResponse.json({ error: "Kendi hesabınızı silemezsiniz" }, { status: 400 });
  }

  const [target] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
  if (!target) return NextResponse.json({ error: "Kullanıcı bulunamadı" }, { status: 404 });

  await db.delete(account).where(eq(account.userId, id));
  await db.delete(user).where(eq(user.id, id));

  await logActivity({
    ctx, action: "user.delete", targetType: "user",
    targetId: id, targetLabel: target?.email ?? id, status: "success",
  });
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: Request, { params }: Ctx) {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const { password, name, role } = await req.json().catch(() => ({})) as { password?: string; name?: string; role?: Role };

  // Rol veya başka bir kullanıcı değişiklikleri sadece admin
  const isSelf = ctx.userId === id;
  const wantsRoleChange = role !== undefined;
  const wantsOtherUserEdit = !isSelf;
  if (wantsRoleChange || wantsOtherUserEdit) {
    try {
      requirePermission(ctx, "user.write");
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      throw e;
    }
  }

  // Doğrulamalar herhangi bir yazmadan ÖNCE — aksi halde geçersiz rol/şifre ile
  // gelen istekte isim yine de güncelleniyor, yanıt 400 dönse de kısmi değişiklik kalıyordu.
  if (role !== undefined && !["admin", "operator", "viewer"].includes(role)) {
    return NextResponse.json({ error: "Geçersiz rol" }, { status: 400 });
  }
  if (password !== undefined && (typeof password !== "string" || password.length < 8)) {
    return NextResponse.json({ error: "Şifre en az 8 karakter olmalı" }, { status: 400 });
  }

  const [targetUser] = await db.select({ id: user.id }).from(user).where(eq(user.id, id));
  if (!targetUser) return NextResponse.json({ error: "Kullanıcı bulunamadı" }, { status: 404 });

  if (name) {
    await db.update(user).set({ name, updatedAt: new Date() }).where(eq(user.id, id));
  }

  if (role) {
    // Son admini elle demote etmeyi engelle
    if (role !== "admin") {
      const admins = await db.select({ id: user.id }).from(user).where(eq(user.role, "admin"));
      const [current] = await db.select({ role: user.role }).from(user).where(eq(user.id, id));
      if (current?.role === "admin" && admins.length <= 1) {
        return NextResponse.json({ error: "Son admin rolü değiştirilemez" }, { status: 400 });
      }
    }
    await db.update(user).set({ role, updatedAt: new Date() }).where(eq(user.id, id));
    await logActivity({ ctx, action: "user.role.update", targetType: "user", targetId: id, details: `role=${role}` });
  }

  if (password) {
    // better-auth'un kendi hash fonksiyonu (varsayılan scrypt) kullanılmalı —
    // önceden bcrypt ile hash'leniyordu, better-auth bunu doğrulayamadığı için
    // şifresi değiştirilen kullanıcı bir daha giriş YAPAMIYORDU.
    const hashed = await (await auth.$context).password.hash(password);
    const credentialWhere = and(eq(account.userId, id), eq(account.providerId, "credential"));
    const [acc] = await db.select().from(account).where(credentialWhere).limit(1);
    if (acc) {
      await db.update(account).set({ password: hashed, updatedAt: new Date() }).where(credentialWhere);
      await logActivity({ ctx, action: "user.password.reset", targetType: "user", targetId: id });
    } else {
      return NextResponse.json({ error: "Kullanıcı hesabı bulunamadı" }, { status: 404 });
    }
  }

  return NextResponse.json({ ok: true });
}
