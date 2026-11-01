export const dynamic = "force-dynamic";

import { downloadFromDrive } from "@/lib/google-drive";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

type Ctx = { params: Promise<{ fileId: string }> };

/**
 * GET /api/backup/drive/[fileId]/download — Faz 22 (çapraz panel görünürlüğü).
 * Bu panelde eşleşen bir site bulunamayan (başka bir panelde yönetilen domain'e
 * ait) Drive yedekleri için salt-okunur indirme noktası. Yerel `backup`
 * tablosunda satırı OLMAYAN dosyalar için fileId'yi doğrudan Drive'dan çeker.
 */
export async function GET(req: Request, { params }: Ctx) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { fileId } = await params;
  // İstemciden gelen ad doğrudan Content-Disposition'a yazılıyordu — tırnak/CRLF
  // ile header bozulması/enjeksiyonu (ve CRLF'de Headers hatası → 500) mümkündü.
  const rawName = new URL(req.url).searchParams.get("name") || `${fileId}.bin`;
  const name = rawName.replace(/[\x00-\x1f\x7f"\\/]/g, "_").slice(0, 200);

  let buf: Buffer;
  try {
    buf = await downloadFromDrive(fileId);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "İndirme başarısız" },
      { status: 500 }
    );
  }

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Content-Length": String(buf.length),
    },
  });
}
