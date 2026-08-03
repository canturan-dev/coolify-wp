export const dynamic = "force-dynamic";

import cron from "node-cron";
import { getConfig, saveConfig } from "@/lib/config";
import { rescheduleBackupCron } from "@/lib/cron";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

/**
 * Yedekleme Ayarları (Faz 23) — Yedekler sayfasındaki "Ayarlar" modülünün
 * backend'i. Genel Ayarlar sayfasından (admin-only "settings.write") ayrı
 * tutuldu çünkü bu, backup akışının bir parçası — operatörler de (backup.write)
 * yönetebilmeli.
 */
const DEFAULT_BACKUP_CRON = "0 2 * * *";

export async function GET() {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const cfg = await getConfig();
  return NextResponse.json({
    backupEnabled: cfg.backupEnabled !== "false", // varsayılan: açık
    backupCron: cfg.backupCron?.trim() || DEFAULT_BACKUP_CRON,
    backupRetentionDays: cfg.backupRetentionDays || "",
    backupMaxCount: cfg.backupMaxCount || "",
  });
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "backup.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await req.json() as {
    backupEnabled?: boolean;
    backupCron?: string;
    backupRetentionDays?: string | number;
    backupMaxCount?: string | number;
  };

  if (body.backupCron !== undefined) {
    const expr = body.backupCron.trim();
    if (!expr || !cron.validate(expr)) {
      return NextResponse.json({ error: `Geçersiz cron ifadesi: "${expr}"` }, { status: 400 });
    }
  }

  const retention = body.backupRetentionDays !== undefined ? Number(body.backupRetentionDays) : undefined;
  if (retention !== undefined && (Number.isNaN(retention) || retention < 0)) {
    return NextResponse.json({ error: "Saklama süresi geçersiz (0 veya pozitif bir sayı olmalı)" }, { status: 400 });
  }

  const maxCount = body.backupMaxCount !== undefined ? Number(body.backupMaxCount) : undefined;
  if (maxCount !== undefined && (Number.isNaN(maxCount) || maxCount < 0)) {
    return NextResponse.json({ error: "Maksimum limit geçersiz (0 veya pozitif bir sayı olmalı)" }, { status: 400 });
  }

  await saveConfig({
    backupEnabled: body.backupEnabled === undefined ? undefined : String(body.backupEnabled),
    backupCron: body.backupCron?.trim(),
    backupRetentionDays: retention !== undefined ? String(retention) : undefined,
    backupMaxCount: maxCount !== undefined ? String(maxCount) : undefined,
  });

  // Değişiklik anında uygulanır — süreç yeniden başlatmaya gerek yok
  await rescheduleBackupCron();

  await logActivity({
    ctx,
    action: "backup.settings.update",
    targetType: "setting",
    targetLabel: "backup-schedule",
  });

  return NextResponse.json({ ok: true });
}
