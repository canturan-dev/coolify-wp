export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getDriveAccountInfo, testDriveConnection } from "@/lib/google-drive";
import { getDomscanStatus } from "@/lib/domscan";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

const ALLOWED_KEYS = ["google_drive_json"] as const;
type AllowedKey = typeof ALLOWED_KEYS[number];

export async function GET() {
  try {
    requirePermission(await requireAuth(), "settings.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const driveInfo = await getDriveAccountInfo();
  const domscanStatus = await getDomscanStatus();

  return NextResponse.json({
    driveConfigured: driveInfo.configured,
    driveEmail: driveInfo.email,
    driveSource: driveInfo.type,
    oauthAvailable: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    domscanConnected: domscanStatus.ok,
    domscanCheckedAt: domscanStatus.checkedAt,
    domscanError: domscanStatus.error,
  });
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "settings.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { key, value, action } = await req.json().catch(() => ({})) as { key?: AllowedKey; value?: string; action?: string };

  // Drive bağlantı testi
  if (action === "test-drive") {
    const ok = await testDriveConnection(value);
    return NextResponse.json({ ok });
  }

  // Drive OAuth bağlantısını kesmek için
  if (action === "remove-drive") {
    await db.delete(appSettings).where(eq(appSettings.key, "google_drive_json"));
    await db.delete(appSettings).where(eq(appSettings.key, "google_drive_oauth"));
    await logActivity({ ctx, action: "settings.drive.remove", targetType: "setting", targetLabel: "google-drive" });
    return NextResponse.json({ ok: true });
  }

  if (!key || !ALLOWED_KEYS.includes(key)) {
    return NextResponse.json({ error: "Geçersiz anahtar" }, { status: 400 });
  }
  if (!value?.trim()) {
    return NextResponse.json({ error: "Değer boş olamaz" }, { status: 400 });
  }

  // JSON geçerliliğini kontrol et
  if (key === "google_drive_json") {
    try {
      const parsed = JSON.parse(value);
      if (!parsed.client_email || !parsed.private_key) {
        return NextResponse.json({ error: "Geçersiz service account JSON — client_email veya private_key eksik" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Geçersiz JSON formatı" }, { status: 400 });
    }
  }

  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  await logActivity({ ctx, action: "settings.update", targetType: "setting", targetLabel: key });

  return NextResponse.json({ ok: true });
}
