"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ShieldAlert, ShieldCheck, Loader2, AlertTriangle, CheckCircle2, Clock,
  Settings, ScanLine, ChevronDown, ChevronUp, FileWarning, DatabaseZap, RefreshCw,
} from "lucide-react";

interface WpSite { id: string; name: string; domain: string; }

interface Finding {
  source: "file" | "database";
  path?: string;
  table?: "posts" | "options";
  signature: string;
  action: "quarantined" | "cleaned" | "reported";
  matchCount?: number;
}

interface Scan {
  id: string;
  siteId: string;
  siteName?: string | null;
  siteDomain?: string | null;
  status: "running" | "completed" | "failed";
  triggeredBy: "manual" | "scheduled";
  filesScanned: number | null;
  threatsFound: number;
  threatsQuarantined: number;
  dbThreatsFound: number;
  dbThreatsCleaned: number;
  findings: string | null;
  logs: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface SecuritySettings {
  securityScanEnabled: boolean;
  securityScanCron: string;
  securityScanAutoCleanDb: boolean;
}

const CRON_PRESETS = [
  { label: "Her gece 03:30", value: "30 3 * * *" },
  { label: "Her 12 saatte bir", value: "0 */12 * * *" },
  { label: "Her 6 saatte bir", value: "0 */6 * * *" },
  { label: "Haftalık (Pazar 05:00)", value: "0 5 * * 0" },
];

const cardCls = "bg-card border border-border rounded-lg";

function StatusBadge({ status }: { status: Scan["status"] }) {
  const map: Record<Scan["status"], { label: string; cls: string; spin?: boolean }> = {
    completed: { label: "Tamamlandı", cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
    failed: { label: "Başarısız", cls: "text-red-400 bg-red-500/10 border-red-500/20" },
    running: { label: "Taranıyor", cls: "text-blue-400 bg-blue-500/10 border-blue-500/20", spin: true },
  };
  const v = map[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${v.cls}`}>
      {v.spin ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : status === "completed" ? <CheckCircle2 className="h-2.5 w-2.5" /> : status === "failed" ? <AlertTriangle className="h-2.5 w-2.5" /> : <Clock className="h-2.5 w-2.5" />}
      {v.label}
    </span>
  );
}

/** Bozuk/yarım kalmış findings JSON'u tüm sayfayı çökertmesin */
function parseFindings(raw: string | null): Finding[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export default function SecurityPage() {
  const [sites, setSites] = useState<WpSite[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(true);
  const [triggeringAll, setTriggeringAll] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settings, setSettings] = useState<SecuritySettings>({
    securityScanEnabled: true, securityScanCron: "30 3 * * *", securityScanAutoCleanDb: true,
  });

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/security");
      if (!res.ok) throw new Error((await res.json()).error);
      const data = await res.json();
      setSites(data.sites ?? []);
      setScans(data.scans ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Güvenlik verisi yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(fetchData); }, [fetchData]);

  const runningSiteIds = new Set(scans.filter((s) => s.status === "running").map((s) => s.siteId));
  const anyRunning = runningSiteIds.size > 0;

  // Herhangi bir tarama çalışırken sessizce yenile (backups sayfasındaki desenle aynı)
  useEffect(() => {
    if (anyRunning) {
      pollRef.current = setInterval(fetchData, 4000);
    } else if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [anyRunning, fetchData]);

  async function triggerScan(siteId?: string) {
    if (!siteId) setTriggeringAll(true);
    try {
      const res = await fetch("/api/security/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(siteId ? { siteId } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(siteId ? "Tarama başlatıldı" : "Tüm siteler için tarama başlatıldı");
      fetchData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Tarama başlatılamadı");
    } finally {
      setTriggeringAll(false);
    }
  }

  async function fetchSettings() {
    setLoadingSettings(true);
    try {
      const res = await fetch("/api/security/settings");
      if (!res.ok) throw new Error("Ayarlar yüklenemedi");
      setSettings(await res.json());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ayarlar yüklenemedi");
    } finally {
      setLoadingSettings(false);
    }
  }

  async function cancelScan(scanId: string) {
    try {
      const res = await fetch(`/api/security/scan/${scanId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success("Tarama iptal edildi");
      fetchData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Tarama iptal edilemedi");
    }
  }

  async function saveSettings() {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/security/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success("Tarama ayarları kaydedildi");
      setSettingsOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ayarlar kaydedilemedi");
    } finally {
      setSavingSettings(false);
    }
  }

  const totalScans = scans.length;
  const totalQuarantined = scans.reduce((s, r) => s + (r.threatsQuarantined || 0), 0);
  const totalDbCleaned = scans.reduce((s, r) => s + (r.dbThreatsCleaned || 0), 0);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="overline mb-2">Sistem · ClamAV Anti-Virüs</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Güvenlik</h1>
          <p className="text-sm text-zinc-500 mt-1.5">Dosya ve veritabanı zararlı yazılım taraması — otomatik karantina + DB temizliği</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline" size="sm"
            onClick={() => { setSettingsOpen(true); fetchSettings(); }}
            className="h-8 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5"
            data-testid="security-settings-btn"
          >
            <Settings className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />
            Tarama Ayarları
          </Button>
          <Button
            size="sm" disabled={anyRunning || triggeringAll || sites.length === 0}
            onClick={() => triggerScan()}
            className="bg-primary hover:bg-primary/90 text-white h-8"
            data-testid="security-scan-all-btn"
          >
            {triggeringAll ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <ScanLine className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
            Tümünü Tara
          </Button>
        </div>
      </div>

      {/* Özet kartları */}
      <div className="grid grid-cols-3 gap-4">
        <div className={`${cardCls} p-5`}>
          <div className="text-3xl font-bold text-zinc-200">{totalScans}</div>
          <p className="text-xs text-zinc-500 mt-1">Toplam Tarama</p>
        </div>
        <div className={`${cardCls} p-5 border-amber-500/20 bg-amber-500/5`}>
          <div className={`text-3xl font-bold ${totalQuarantined === 0 ? "text-zinc-600" : "text-amber-400"}`}>{totalQuarantined}</div>
          <p className="text-xs text-zinc-500 mt-1">Karantinaya Alınan Dosya</p>
        </div>
        <div className={`${cardCls} p-5 border-emerald-500/20 bg-emerald-500/5`}>
          <div className={`text-3xl font-bold ${totalDbCleaned === 0 ? "text-zinc-600" : "text-emerald-400"}`}>{totalDbCleaned}</div>
          <p className="text-xs text-zinc-500 mt-1">Temizlenen DB Kaydı</p>
        </div>
      </div>

      {/* Site bazlı tarama */}
      <div>
        <h2 className="text-sm font-semibold text-zinc-300 mb-3 font-[family-name:var(--font-heading)]">Siteler</h2>
        {loading ? (
          <div className="space-y-2">
            {[...Array(3)].map((_, i) => <div key={i} className="h-14 animate-pulse bg-card rounded-lg" />)}
          </div>
        ) : sites.length === 0 ? (
          <div className={`${cardCls} flex flex-col items-center justify-center py-16 text-zinc-600`}>
            <ShieldCheck className="h-10 w-10 mb-4 opacity-20" strokeWidth={1} />
            <p className="text-sm">Site bulunamadı</p>
          </div>
        ) : (
          <div className={`${cardCls} overflow-hidden`} data-testid="security-site-list">
            {sites.map((s, i) => {
              const isRunning = runningSiteIds.has(s.id);
              const lastScan = scans.find((sc) => sc.siteId === s.id);
              return (
                <div key={s.id} className={`flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors ${i > 0 ? "border-t border-white/5" : ""}`} data-testid={`security-site-row-${s.id}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{s.name}</p>
                    <p className="font-mono text-[11px] text-zinc-600 truncate">{s.domain}</p>
                  </div>
                  {lastScan && (
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={isRunning ? "running" : lastScan.status} />
                      <span className="text-[11px] text-zinc-600 hidden sm:inline">{formatDate(lastScan.createdAt)}</span>
                    </div>
                  )}
                  <Button
                    size="sm" variant="outline" disabled={isRunning || anyRunning}
                    onClick={() => triggerScan(s.id)}
                    className="h-7 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 shrink-0"
                    data-testid={`security-scan-site-btn-${s.id}`}
                  >
                    {isRunning ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <ScanLine className="h-3 w-3 mr-1.5" strokeWidth={1.5} />}
                    Tara
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tarama geçmişi */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-zinc-300 font-[family-name:var(--font-heading)]">Tarama Geçmişi</h2>
          <Button variant="ghost" size="sm" onClick={fetchData} className="h-7 text-xs text-zinc-500 hover:text-white" data-testid="security-refresh-btn">
            <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} />
            Yenile
          </Button>
        </div>
        {scans.length === 0 ? (
          <div className={`${cardCls} flex flex-col items-center justify-center py-12 text-zinc-600`}>
            <ShieldAlert className="h-8 w-8 mb-3 opacity-20" strokeWidth={1} />
            <p className="text-sm">Henüz tarama yapılmadı</p>
          </div>
        ) : (
          <div className={`${cardCls} overflow-hidden`} data-testid="security-scan-history">
            {scans.map((scan, i) => {
              const findings = parseFindings(scan.findings);
              const isExpanded = expandedId === scan.id;
              return (
                <div key={scan.id} className={i > 0 ? "border-t border-white/5" : ""}>
                  <div className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors">
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : scan.id)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left"
                      data-testid={`security-scan-row-${scan.id}`}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">{scan.siteName ?? scan.siteDomain}</p>
                        <p className="font-mono text-[11px] text-zinc-600 truncate">{scan.siteDomain} · {scan.triggeredBy === "manual" ? "Manuel" : "Zamanlanmış"} · {formatDate(scan.createdAt)}</p>
                      </div>
                      <div className="hidden sm:flex items-center gap-4 shrink-0">
                        <div className="flex items-center gap-1.5 text-xs text-amber-400">
                          <FileWarning className="h-3.5 w-3.5" strokeWidth={1.5} />
                          {scan.threatsQuarantined}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                          <DatabaseZap className="h-3.5 w-3.5" strokeWidth={1.5} />
                          {scan.dbThreatsCleaned}/{scan.dbThreatsFound}
                        </div>
                      </div>
                    </button>
                    <StatusBadge status={scan.status} />
                    {scan.status === "running" && (
                      <Button
                        size="sm" variant="ghost"
                        onClick={() => cancelScan(scan.id)}
                        className="h-6 px-2 text-[11px] text-red-400 hover:text-red-300 hover:bg-red-500/10 shrink-0"
                        data-testid={`security-scan-cancel-btn-${scan.id}`}
                      >
                        İptal Et
                      </Button>
                    )}
                    <button onClick={() => setExpandedId(isExpanded ? null : scan.id)} className="shrink-0" data-testid={`security-scan-expand-btn-${scan.id}`}>
                      {isExpanded ? <ChevronUp className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 space-y-3">
                      {scan.errorMessage && (
                        <p className="text-xs text-red-400 bg-red-500/5 border border-red-500/20 rounded px-3 py-2">{scan.errorMessage}</p>
                      )}
                      {findings.length > 0 && (
                        <div className="border border-white/10 rounded overflow-hidden">
                          {findings.map((f, fi) => (
                            <div key={fi} className={`flex items-center gap-2 px-3 py-2 text-xs ${fi > 0 ? "border-t border-white/5" : ""}`}>
                              {f.source === "file" ? <FileWarning className="h-3.5 w-3.5 text-amber-400 shrink-0" strokeWidth={1.5} /> : <DatabaseZap className="h-3.5 w-3.5 text-blue-400 shrink-0" strokeWidth={1.5} />}
                              <span className="font-mono text-zinc-400 truncate flex-1">
                                {f.source === "file" ? f.path : `${f.table} tablosu`} — {f.signature}
                                {f.matchCount ? ` (${f.matchCount} kayıt)` : ""}
                              </span>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${
                                f.action === "quarantined" ? "text-amber-400 border-amber-500/20 bg-amber-500/10"
                                : f.action === "cleaned" ? "text-emerald-400 border-emerald-500/20 bg-emerald-500/10"
                                : "text-zinc-400 border-white/10 bg-white/5"
                              }`}>
                                {f.action === "quarantined" ? "Karantinada" : f.action === "cleaned" ? "Temizlendi" : "Raporlandı"}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {scan.logs && (
                        <pre className="terminal-log text-[11px] max-h-64 overflow-y-auto whitespace-pre-wrap" data-testid={`security-scan-log-${scan.id}`}>
                          {scan.logs}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tarama Ayarları */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="bg-card border-white/10 max-w-md" data-testid="security-settings-dialog">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Tarama Ayarları</DialogTitle>
          </DialogHeader>
          {loadingSettings ? (
            <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-zinc-500" /></div>
          ) : (
            <div className="space-y-4">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <Label className="text-sm">Otomatik Tarama</Label>
                  <p className="text-[11px] text-zinc-500 mt-0.5">Zamanlanmış (cron) tarama açık/kapalı</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.securityScanEnabled}
                  onChange={(e) => setSettings((s) => ({ ...s, securityScanEnabled: e.target.checked }))}
                  className="h-4 w-7 shrink-0 rounded-full border-white/20 bg-white/10 accent-blue-500 cursor-pointer"
                  data-testid="security-enabled-switch"
                />
              </label>

              <div>
                <Label className="text-sm mb-2 block">Zamanlama</Label>
                <Select
                  value={CRON_PRESETS.some((p) => p.value === settings.securityScanCron) ? settings.securityScanCron : "custom"}
                  onValueChange={(v) => { if (v && v !== "custom") setSettings((s) => ({ ...s, securityScanCron: v })); }}
                >
                  <SelectTrigger className="bg-white/5 border-white/10 h-9 text-sm" data-testid="security-cron-preset-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CRON_PRESETS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                    <SelectItem value="custom">Özel cron ifadesi</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={settings.securityScanCron}
                  onChange={(e) => setSettings((s) => ({ ...s, securityScanCron: e.target.value }))}
                  placeholder="30 3 * * *"
                  className="bg-white/5 border-white/10 h-9 text-sm font-mono mt-2"
                  data-testid="security-cron-input"
                />
              </div>

              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <Label className="text-sm">DB&apos;de Otomatik Temizle</Label>
                  <p className="text-[11px] text-zinc-500 mt-0.5">Bulunan zararlı DB içeriğini otomatik siler (kapalıysa sadece raporlanır)</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.securityScanAutoCleanDb}
                  onChange={(e) => setSettings((s) => ({ ...s, securityScanAutoCleanDb: e.target.checked }))}
                  className="h-4 w-7 shrink-0 rounded-full border-white/20 bg-white/10 accent-blue-500 cursor-pointer"
                  data-testid="security-autoclean-switch"
                />
              </label>

              <Button onClick={saveSettings} disabled={savingSettings} className="w-full bg-primary hover:bg-primary/90" data-testid="security-settings-save-btn">
                {savingSettings ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Kaydet
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
