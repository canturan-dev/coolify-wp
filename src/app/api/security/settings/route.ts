export const dynamic = "force-dynamic";

import cron from "node-cron";
import { getConfig, saveConfig } from "@/lib/config";
import { rescheduleSecurityScanCron } from "@/lib/cron";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

const DEFAULT_SECURITY_SCAN_CRON = "30 3 * * *";

export async function GET() {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const cfg = await getConfig();
  return NextResponse.json({
    securityScanEnabled: cfg.securityScanEnabled !== "false", // varsayılan: açık
    securityScanCron: cfg.securityScanCron?.trim() || DEFAULT_SECURITY_SCAN_CRON,
    securityScanAutoCleanDb: cfg.securityScanAutoCleanDb !== "false", // varsayılan: açık
  });
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "security.settings.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await req.json() as {
    securityScanEnabled?: boolean;
    securityScanCron?: string;
    securityScanAutoCleanDb?: boolean;
  };

  if (body.securityScanCron !== undefined) {
    const expr = body.securityScanCron.trim();
    if (!expr || !cron.validate(expr)) {
      return NextResponse.json({ error: `Geçersiz cron ifadesi: "${expr}"` }, { status: 400 });
    }
  }

  await saveConfig({
    securityScanEnabled: body.securityScanEnabled === undefined ? undefined : String(body.securityScanEnabled),
    securityScanCron: body.securityScanCron?.trim(),
    securityScanAutoCleanDb: body.securityScanAutoCleanDb === undefined ? undefined : String(body.securityScanAutoCleanDb),
  });

  // Değişiklik anında uygulanır — süreç yeniden başlatmaya gerek yok
  await rescheduleSecurityScanCron();

  await logActivity({
    ctx,
    action: "security.settings.update",
    targetType: "setting",
    targetLabel: "security-scan-schedule",
  });

  return NextResponse.json({ ok: true });
}
