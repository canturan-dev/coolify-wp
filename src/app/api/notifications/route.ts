export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { getNotificationConfig, saveNotificationConfig, sendAlert, type NotificationConfig } from "@/lib/alerts";
import { logActivity } from "@/lib/activity";

function maskSecret(v: string): string {
  if (!v) return "";
  if (v.length < 8) return "●●●●●●";
  return v.slice(0, 4) + "●●●●●●" + v.slice(-4);
}

export async function GET() {
  try {
    const ctx = await requireAuth();
    const cfg = await getNotificationConfig();
    // Adminden başkasına secret'ları maskeli döndür
    if (ctx.role !== "admin") {
      cfg.telegram.botToken = maskSecret(cfg.telegram.botToken);
      cfg.discord.webhookUrl = cfg.discord.webhookUrl ? maskSecret(cfg.discord.webhookUrl) : "";
      cfg.slack.webhookUrl = cfg.slack.webhookUrl ? maskSecret(cfg.slack.webhookUrl) : "";
    }
    return NextResponse.json(cfg);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "notification.write");
    const body = (await req.json()) as Partial<NotificationConfig> & { _test?: boolean };
    const current = await getNotificationConfig();

    // Boş secret'lar mevcut değeri korusun (maskeleme UX'i için)
    const merged: NotificationConfig = {
      telegram: {
        botToken: body.telegram?.botToken || current.telegram.botToken,
        chatId: body.telegram?.chatId ?? current.telegram.chatId,
        enabled: body.telegram?.enabled ?? current.telegram.enabled,
      },
      discord: {
        webhookUrl: body.discord?.webhookUrl || current.discord.webhookUrl,
        enabled: body.discord?.enabled ?? current.discord.enabled,
      },
      slack: {
        webhookUrl: body.slack?.webhookUrl || current.slack.webhookUrl,
        enabled: body.slack?.enabled ?? current.slack.enabled,
      },
      events: { ...current.events, ...(body.events ?? {}) },
    };

    await saveNotificationConfig(merged);
    await logActivity({ ctx, action: "notification.update", targetType: "setting" });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** Test bildirimi gönderir — tüm etkin kanallar için. */
export async function POST() {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "notification.write");
    await sendAlert({
      event: "serviceRestart", // test olayı — herhangi bir aktif event yeterli
      title: "CoolWP Test Bildirimi",
      body: `Bildirim yapılandırması çalışıyor. Gönderen: ${ctx.email}`,
      level: "info",
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
