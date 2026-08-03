export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { backup } from "@/lib/db/schema";
import { downloadFromDrive } from "@/lib/google-drive";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import * as fs from "fs/promises";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/backup/[id]/download — yedeği panel üzerinden indirir.
 *
 * Önceki sorun: Frontend'de bu route hiç yoktu (404) VE Drive yapılandırılıyken
 * `filePath` DB'de her zaman null tutuluyordu — indirme linki doğrudan Drive'ın
 * eski/kararsız `uc?export=download` formatına düşüyordu (büyük dosyalarda/bazı
 * hesaplarda virüs taraması onay sayfası gösterir, direkt indirmez). Artık panel
 * kendi Drive kimlik bilgileriyle dosyayı sunucu tarafında çekip stream ediyor —
 * hem lokal hem Drive'daki yedekler için tek, güvenilir indirme noktası.
 */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [rec] = await db.select().from(backup).where(eq(backup.id, id));
  if (!rec) return NextResponse.json({ error: "Yedek bulunamadı" }, { status: 404 });
  if (rec.status !== "completed") {
    return NextResponse.json({ error: "Yedek henüz tamamlanmadı" }, { status: 400 });
  }

  const ext = rec.type === "database" ? "sql" : "tar.gz";
  const filename = `${rec.siteId}_${rec.type}_${rec.id}.${ext}`;

  let buf: Buffer;
  try {
    if (rec.filePath) {
      buf = await fs.readFile(rec.filePath);
    } else if (rec.gdriveFileId) {
      buf = await downloadFromDrive(rec.gdriveFileId);
    } else {
      return NextResponse.json({ error: "Yedek dosyası bulunamıyor (ne lokalde ne Drive'da)" }, { status: 404 });
    }
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "İndirme başarısız" },
      { status: 500 }
    );
  }

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": rec.type === "database" ? "application/sql" : "application/gzip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(buf.length),
    },
  });
}
