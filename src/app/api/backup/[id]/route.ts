export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { backup } from "@/lib/db/schema";
import { deleteFromDrive } from "@/lib/google-drive";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import * as fs from "fs/promises";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requireAuth();
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [rec] = await db.select().from(backup).where(eq(backup.id, id));
  if (!rec) return NextResponse.json({ error: "Yedek bulunamadı" }, { status: 404 });
  return NextResponse.json(rec);
}

export async function DELETE(_req: Request, { params }: Ctx) {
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

  // Lokal dosya varsa diskten de sil (aksi halde yedek satırı silinse de disk dolmaya devam eder)
  if (rec.filePath) {
    await fs.unlink(rec.filePath).catch(() => {});
  }
  // Google Drive'daki dosyayı sil — ANCAK bu yedek başka bir panel/makineden
  // içe aktarıldıysa (importedFromDrive) DOKUNMA: gdriveFileId, bu panelin
  // SAHİP OLMADIĞI, başka bir panelin oluşturduğu gerçek Drive dosyasına
  // işaret ediyor. Silersek o dosya diğer tüm panellerde de kaybolur —
  // Faz 22'nin amacını (çapraz panel görünürlüğü) baltalar. Bu durumda
  // sadece bu panelin yerel referansı (satır) kaldırılır, gerçek dosyaya
  // dokunulmaz (bir sonraki senkronizasyonda tekrar "eşleşmeyen" değil,
  // aynı gdriveFileId zaten bilinmediğinden tekrar içe aktarılabilir —
  // bu istenen davranış, kalıcı silme değil sadece listeden gizleme).
  if (rec.gdriveFileId && !rec.importedFromDrive) {
    await deleteFromDrive(rec.gdriveFileId).catch(() => {});
  }

  await db.delete(backup).where(eq(backup.id, id));
  await logActivity({ ctx, action: "backup.delete", targetType: "site", targetId: rec.siteId, targetLabel: rec.type });
  return NextResponse.json({ ok: true });
}
