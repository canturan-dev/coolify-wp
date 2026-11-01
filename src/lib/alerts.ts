/**
 * Bildirim gönderme motoru — site downtime, backup fail, güncelleme uyarısı vs.
 * Yapılandırma appSettings'te "notification_config" anahtarında JSON olarak saklanır:
 *   {
 *     telegram: { botToken, chatId, enabled },
 *     discord:  { webhookUrl, enabled },
 *     slack:    { webhookUrl, enabled },
 *     events:   { siteDown, backupFailed, updateAvailable, serviceRestart }
 *   }
 */
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

const CONFIG_KEY = "notification_config";

export interface NotificationConfig {
  telegram: { botToken: string; chatId: string; enabled: boolean };
  discord:  { webhookUrl: string; enabled: boolean };
  slack:    { webhookUrl: string; enabled: boolean };
  events:   {
    siteDown: boolean;
    siteRecovered: boolean;
    backupFailed: boolean;
    backupCompleted: boolean;
    updateAvailable: boolean;
    serviceRestart: boolean;
    malwareFound: boolean;
  };
}

const DEFAULT: NotificationConfig = {
  telegram: { botToken: "", chatId: "", enabled: false },
  discord:  { webhookUrl: "", enabled: false },
  slack:    { webhookUrl: "", enabled: false },
  events:   {
    siteDown: true, siteRecovered: true, backupFailed: true,
    backupCompleted: false, updateAvailable: false, serviceRestart: true,
    malwareFound: true,
  },
};

export async function getNotificationConfig(): Promise<NotificationConfig> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, CONFIG_KEY));
  if (!row?.value) return DEFAULT;
  try {
    // Bölüm bazında birleştir — sığ birleştirmede kayıtlı `events` objesi
    // DEFAULT.events'i tamamen eziyordu; sonradan eklenen olaylar (ör.
    // siteRecovered, malwareFound) eski kayıtlarda `undefined` → hiç gönderilmiyordu.
    const saved = JSON.parse(row.value) as Partial<NotificationConfig>;
    return {
      telegram: { ...DEFAULT.telegram, ...(saved.telegram ?? {}) },
      discord:  { ...DEFAULT.discord, ...(saved.discord ?? {}) },
      slack:    { ...DEFAULT.slack, ...(saved.slack ?? {}) },
      events:   { ...DEFAULT.events, ...(saved.events ?? {}) },
    };
  } catch {
    return DEFAULT;
  }
}

export async function saveNotificationConfig(cfg: NotificationConfig): Promise<void> {
  const now = new Date();
  await db
    .insert(appSettings)
    .values({ key: CONFIG_KEY, value: JSON.stringify(cfg), updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: JSON.stringify(cfg), updatedAt: now } });
}

/** Uygulama olayı → tüm etkin kanallara paralel gönder. */
export type AlertEvent = keyof NotificationConfig["events"];

export interface AlertMessage {
  event: AlertEvent;
  title: string;
  body: string;
  level: "info" | "warning" | "error";
  url?: string;
}

export async function sendAlert(msg: AlertMessage): Promise<void> {
  const cfg = await getNotificationConfig();
  if (!cfg.events[msg.event]) return; // olay abone değil

  const jobs: Promise<unknown>[] = [];
  if (cfg.telegram.enabled && cfg.telegram.botToken && cfg.telegram.chatId) {
    jobs.push(sendTelegram(cfg.telegram, msg));
  }
  if (cfg.discord.enabled && cfg.discord.webhookUrl) {
    jobs.push(sendDiscord(cfg.discord.webhookUrl, msg));
  }
  if (cfg.slack.enabled && cfg.slack.webhookUrl) {
    jobs.push(sendSlack(cfg.slack.webhookUrl, msg));
  }
  await Promise.allSettled(jobs);
}

const EMOJI: Record<AlertMessage["level"], string> = {
  info: "ℹ️", warning: "⚠️", error: "🚨",
};

/** Telegram (legacy) Markdown özel karakterlerini escape eder — escape edilmezse
 * `wp_options`, `site_com` gibi metinlerdeki `_` / `*` yüzünden Telegram mesajı
 * "can't parse entities" (HTTP 400) ile REDDEDİYOR ve bildirim sessizce kayboluyordu. */
function escapeTelegramMd(s: string): string {
  return s.replace(/([_*`[])/g, "\\$1");
}

async function sendTelegram(t: NotificationConfig["telegram"], msg: AlertMessage) {
  const text = `${EMOJI[msg.level]} *${escapeTelegramMd(msg.title)}*\n\n${escapeTelegramMd(msg.body)}${msg.url ? `\n\n${msg.url}` : ""}`;
  const url = `https://api.telegram.org/bot${t.botToken}/sendMessage`;
  await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: t.chatId, text, parse_mode: "Markdown", disable_web_page_preview: true }),
  }).catch((e) => console.error("[alert] telegram:", e));
}

async function sendDiscord(webhookUrl: string, msg: AlertMessage) {
  const color = msg.level === "error" ? 0xef4444 : msg.level === "warning" ? 0xf59e0b : 0x3b82f6;
  await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      embeds: [{
        title: `${EMOJI[msg.level]} ${msg.title}`,
        description: msg.body,
        color,
        url: msg.url,
        timestamp: new Date().toISOString(),
        footer: { text: "CoolWP" },
      }],
    }),
  }).catch((e) => console.error("[alert] discord:", e));
}

async function sendSlack(webhookUrl: string, msg: AlertMessage) {
  await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: `${EMOJI[msg.level]} *${msg.title}*\n${msg.body}${msg.url ? `\n<${msg.url}|Detay>` : ""}`,
    }),
  }).catch((e) => console.error("[alert] slack:", e));
}
