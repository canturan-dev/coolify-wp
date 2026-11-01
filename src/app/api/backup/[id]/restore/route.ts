export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { backup } from "@/lib/db/schema";
import { runRestore } from "@/lib/restore-engine";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Ctx) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "backup.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;

  const [rec] = await db.select().from(backup).where(eq(backup.id, id));
  if (!rec) return NextResponse.json({ error: "Yedek bulunamadı" }, { status: 404 });
  if (rec.status !== "completed")
    return NextResponse.json({ error: "Yalnızca tamamlanmış yedekler geri yüklenebilir" }, { status: 400 });
  if (!rec.gdriveFileId && !rec.filePath)
    return NextResponse.json({ error: "Bu yedeğin dosyası ne Drive'da ne lokalde bulunuyor" }, { status: 400 });
  if (rec.restoreStatus === "running")
    return NextResponse.json({ error: "Bu yedek zaten geri yükleniyor" }, { status: 409 });

  // "running" durumunu ATOMİK olarak al — runRestore bunu arka planda (gecikmeli)
  // set ettiği için çift tıklama / eşzamanlı istekte iki restore aynı anda başlıyordu.
  const claimed = await db
    .update(backup)
    .set({ restoreStatus: "running", restoreLog: "", restoreCompletedAt: null })
    .where(and(eq(backup.id, id), or(isNull(backup.restoreStatus), ne(backup.restoreStatus, "running"))))
    .returning({ id: backup.id });
  if (claimed.length === 0)
    return NextResponse.json({ error: "Bu yedek zaten geri yükleniyor" }, { status: 409 });

  runRestore(id).catch(console.error);
  await logActivity({ ctx, action: "backup.restore", targetType: "site", targetId: rec.siteId, targetLabel: rec.type });

  return NextResponse.json({ ok: true });
}

export async function GET(_req: Request, { params }: Ctx) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;

  const [rec] = await db
    .select({
      restoreStatus: backup.restoreStatus,
      restoreLog: backup.restoreLog,
      restoreCompletedAt: backup.restoreCompletedAt,
    })
    .from(backup)
    .where(eq(backup.id, id));

  if (!rec) return NextResponse.json({ error: "Yedek bulunamadı" }, { status: 404 });
  return NextResponse.json(rec);
}
