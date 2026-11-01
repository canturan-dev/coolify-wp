"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Bell, Send, Loader2, MessageCircle } from "lucide-react";

interface NotificationConfig {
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

const EVENT_LABELS: Array<[keyof NotificationConfig["events"], string, string]> = [
  ["siteDown", "Site çevrimdışı", "Bir site erişilemez olduğunda"],
  ["siteRecovered", "Site tekrar açıldı", "Down olan site tekrar online olduğunda"],
  ["backupFailed", "Yedek başarısız", "Yedekleme hata verdiğinde"],
  ["backupCompleted", "Yedek tamamlandı", "Her başarılı yedek sonrası"],
  ["updateAvailable", "Güncelleme mevcut", "WP core/eklenti/tema güncellemesi çıktığında"],
  ["serviceRestart", "Servis yeniden başlatıldı", "OLS/MySQL/Redis manuel restart edildiğinde"],
  ["malwareFound", "Zararlı yazılım bulundu", "Güvenlik taramasında dosya/DB'de tehdit bulunduğunda"],
];

export function NotificationSettings() {
  const [cfg, setCfg] = useState<NotificationConfig>(DEFAULT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const fetchCfg = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications");
      if (!res.ok) throw new Error((await res.json()).error);
      setCfg({ ...DEFAULT, ...(await res.json()) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(fetchCfg); }, [fetchCfg]);

  async function save() {
    setSaving(true);
    try {
      // Maskeli secret'ları göndermemek için: içi "●" içeriyorsa boş bırak (backend eski değeri korur)
      const payload: NotificationConfig = JSON.parse(JSON.stringify(cfg));
      if (payload.telegram.botToken.includes("●")) payload.telegram.botToken = "";
      if (payload.discord.webhookUrl.includes("●")) payload.discord.webhookUrl = "";
      if (payload.slack.webhookUrl.includes("●")) payload.slack.webhookUrl = "";

      const res = await fetch("/api/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Bildirim ayarları kaydedildi");
      fetchCfg();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    setTesting(true);
    try {
      const res = await fetch("/api/notifications", { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Test bildirimi gönderildi (etkin kanallara)");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test başarısız");
    } finally {
      setTesting(false);
    }
  }

  if (loading) return <div className="h-64 animate-pulse bg-card border border-border rounded-lg" />;

  const inputCls = "bg-white/5 border-white/10 font-mono text-xs";

  return (
    <div className="space-y-6" data-testid="notifications-tab">
      <div className="flex items-center justify-between">
        <div>
          <p className="overline mb-2">Uyarı Kanalları · Alerts</p>
          <h2 className="text-lg font-bold font-[family-name:var(--font-heading)]">Bildirimler</h2>
          <p className="text-xs text-zinc-500 mt-1">Sistem olaylarını Telegram / Discord / Slack&apos;e gönder</p>
        </div>
        <Button variant="outline" size="sm" onClick={sendTest} disabled={testing} className="h-8 text-xs border-white/10" data-testid="test-notification-btn">
          {testing ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Send className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
          Test Gönder
        </Button>
      </div>

      {/* Kanallar */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* Telegram */}
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded bg-sky-500/10">
                <MessageCircle className="h-3.5 w-3.5 text-sky-400" strokeWidth={1.5} />
              </div>
              <h3 className="text-sm font-semibold text-white">Telegram</h3>
            </div>
            <input type="checkbox" checked={cfg.telegram.enabled}
              onChange={(e) => setCfg({ ...cfg, telegram: { ...cfg.telegram, enabled: e.target.checked } })}
              data-testid="telegram-enabled" className="h-4 w-4" />
          </div>
          <div className="space-y-2">
            <div>
              <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Bot Token</Label>
              <Input value={cfg.telegram.botToken} placeholder="123456:ABC-DEF..."
                onChange={(e) => setCfg({ ...cfg, telegram: { ...cfg.telegram, botToken: e.target.value } })}
                data-testid="telegram-bot-token" className={inputCls} />
            </div>
            <div>
              <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Chat ID</Label>
              <Input value={cfg.telegram.chatId} placeholder="-1001234567890"
                onChange={(e) => setCfg({ ...cfg, telegram: { ...cfg.telegram, chatId: e.target.value } })}
                data-testid="telegram-chat-id" className={inputCls} />
            </div>
          </div>
        </div>

        {/* Discord */}
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded bg-indigo-500/10">
                <MessageCircle className="h-3.5 w-3.5 text-indigo-400" strokeWidth={1.5} />
              </div>
              <h3 className="text-sm font-semibold text-white">Discord</h3>
            </div>
            <input type="checkbox" checked={cfg.discord.enabled}
              onChange={(e) => setCfg({ ...cfg, discord: { ...cfg.discord, enabled: e.target.checked } })}
              data-testid="discord-enabled" className="h-4 w-4" />
          </div>
          <div>
            <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Webhook URL</Label>
            <Input value={cfg.discord.webhookUrl} placeholder="https://discord.com/api/webhooks/..."
              onChange={(e) => setCfg({ ...cfg, discord: { ...cfg.discord, webhookUrl: e.target.value } })}
              data-testid="discord-webhook" className={inputCls} />
          </div>
        </div>

        {/* Slack */}
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded bg-emerald-500/10">
                <MessageCircle className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.5} />
              </div>
              <h3 className="text-sm font-semibold text-white">Slack</h3>
            </div>
            <input type="checkbox" checked={cfg.slack.enabled}
              onChange={(e) => setCfg({ ...cfg, slack: { ...cfg.slack, enabled: e.target.checked } })}
              data-testid="slack-enabled" className="h-4 w-4" />
          </div>
          <div>
            <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Webhook URL</Label>
            <Input value={cfg.slack.webhookUrl} placeholder="https://hooks.slack.com/services/..."
              onChange={(e) => setCfg({ ...cfg, slack: { ...cfg.slack, webhookUrl: e.target.value } })}
              data-testid="slack-webhook" className={inputCls} />
          </div>
        </div>
      </div>

      {/* Event abonelikleri */}
      <div>
        <p className="overline mb-2 flex items-center gap-2">
          <Bell className="h-3 w-3" strokeWidth={1.5} />
          Olay Abonelikleri
        </p>
        <div className="bg-card border border-border rounded-lg p-1">
          {EVENT_LABELS.map(([key, label, desc], i) => (
            <label key={key} className={`flex items-center gap-3 px-4 py-2.5 rounded-md cursor-pointer hover:bg-white/5 ${i > 0 ? "border-t border-white/5" : ""}`}>
              <input type="checkbox" checked={cfg.events[key]}
                onChange={(e) => setCfg({ ...cfg, events: { ...cfg.events, [key]: e.target.checked } })}
                data-testid={`event-${key}`} className="h-4 w-4" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-zinc-200">{label}</p>
                <p className="text-[11px] text-zinc-600">{desc}</p>
              </div>
            </label>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving} className="bg-primary hover:bg-primary/90 h-9" data-testid="save-notifications-btn">
          {saving ? <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" /> : null}
          Ayarları Kaydet
        </Button>
      </div>
    </div>
  );
}
