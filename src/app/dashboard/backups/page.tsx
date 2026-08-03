"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Database, Plus, Download, Trash2, RefreshCw, Loader2, HardDrive, CheckCircle2, AlertCircle, Clock, ExternalLink, Terminal, ChevronUp, Share2, HelpCircle, Settings, RotateCcw } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { IconActionButton } from "@/components/icon-action-button";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";

interface WpSite { id: string; name: string; domain: string; }
interface Backup {
  id: string;
  siteId: string;
  siteName?: string | null;
  siteDomain?: string | null;
  type: string;
  status: string;
  createdAt: string;
  completedAt?: string | null;
  sizeBytes?: number | null;
  filePath?: string | null;
  gdriveFileId?: string | null;
  gdriveWebViewLink?: string | null;
  gdriveDownloadLink?: string | null;
  errorMessage?: string | null;
  logs?: string | null;
  importedFromDrive?: boolean;
  restoreStatus?: string | null;
  restoreLog?: string | null;
  restoreCompletedAt?: string | null;
}
interface UnmatchedRemoteBackup {
  fileId: string;
  name: string;
  domainGuess: string;
  type: string;
  sizeBytes: number | null;
  webViewLink: string;
  createdAt: string;
}
function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string; spin?: boolean }> = {
    completed: { label: "Tamamlandı", cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
    failed:    { label: "Başarısız",  cls: "text-red-400 bg-red-500/10 border-red-500/20" },
    pending:   { label: "Bekliyor",   cls: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
    running:   { label: "Çalışıyor",  cls: "text-blue-400 bg-blue-500/10 border-blue-500/20", spin: true },
  };
  const v = map[status] ?? { label: status, cls: "text-zinc-400 bg-white/5 border-white/10" };
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${v.cls}`}>
      {v.spin
        ? <Loader2 className="h-2.5 w-2.5 animate-spin" />
        : status === "completed" ? <CheckCircle2 className="h-2.5 w-2.5" />
        : status === "failed" ? <AlertCircle className="h-2.5 w-2.5" />
        : <Clock className="h-2.5 w-2.5" />}
      {v.label}
    </span>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const typeLabel: Record<string, string> = {
  full: "Tam Yedek", database: "Veritabanı", files: "Dosyalar",
};

const cardCls = "bg-card border border-border rounded-lg";
const labelCls = "text-[11px] text-zinc-500 uppercase tracking-wider";
const inputCls = "bg-white/5 border-white/10 h-9 text-sm";

interface BackupSettings {
  backupEnabled: boolean;
  backupCron: string;
  backupRetentionDays: string;
  backupMaxCount: string;
}

const CRON_PRESETS = [
  { label: "Her gün 02:00", value: "0 2 * * *" },
  { label: "Her 6 saatte bir", value: "0 */6 * * *" },
  { label: "Her 12 saatte bir", value: "0 */12 * * *" },
  { label: "Haftalık (Pazar 03:00)", value: "0 3 * * 0" },
];

export default function BackupsPage() {
  const [sites, setSites] = useState<WpSite[]>([]);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [unmatchedRemote, setUnmatchedRemote] = useState<UnmatchedRemoteBackup[]>([]);
  const [driveConfigured, setDriveConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ siteId: "", type: "full", keepLocal: false });
  const [filter, setFilter] = useState("all");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  /* Yedekleme Ayarları modülü (Faz 23) */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settings, setSettings] = useState<BackupSettings>({
    backupEnabled: true, backupCron: "0 2 * * *", backupRetentionDays: "", backupMaxCount: "",
  });

  async function fetchSettings() {
    setLoadingSettings(true);
    try {
      const res = await fetch("/api/backup/settings");
      if (!res.ok) throw new Error("Ayarlar yüklenemedi");
      setSettings(await res.json());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ayarlar yüklenemedi");
    } finally {
      setLoadingSettings(false);
    }
  }

  async function saveSettings() {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/backup/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Kaydedilemedi");
      toast.success("Yedekleme ayarları kaydedildi ve anında uygulandı");
      setSettingsOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setSavingSettings(false);
    }
  }

  async function fetchData() {
    setLoading(true);
    try {
      const [sRes, bRes] = await Promise.all([
        fetch("/api/sites"),
        fetch("/api/backup?sync=1"),
      ]);
      if (!sRes.ok) throw new Error("Siteler yüklenemedi");
      if (!bRes.ok) throw new Error("Yedekler yüklenemedi");

      setSites(await sRes.json());
      const bData = await bRes.json();
      setBackups(Array.isArray(bData) ? bData : bData.backups ?? []);
      setDriveConfigured(bData.driveConfigured ?? false);
      setUnmatchedRemote(bData.unmatchedRemote ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Veriler yüklenemedi");
    } finally {
      setLoading(false);
    }
  }

  /** Sessizce (loading spinner göstermeden) yeniler — çalışan yedek varken canlı log/durum takibi için */
  async function fetchDataSilent() {
    try {
      const bRes = await fetch("/api/backup");
      if (!bRes.ok) return;
      const bData = await bRes.json();
      setBackups(Array.isArray(bData) ? bData : bData.backups ?? []);
    } catch {}
  }

  useEffect(() => { fetchData(); }, []);

  useEffect(() => { if (settingsOpen) fetchSettings(); }, [settingsOpen]);

  // Çalışan (status="running") bir yedek veya devam eden bir geri yükleme
  // varken 4 saniyede bir canlı log/durum güncellemesi çek — donma teşhisi
  // için gerçek zamanlı görünürlük (Faz 21 / Faz 24 geri yükleme takibi).
  useEffect(() => {
    const hasRunning = backups.some((b) => b.status === "running" || b.restoreStatus === "running");
    if (!hasRunning) return;
    const interval = setInterval(fetchDataSilent, 4000);
    return () => clearInterval(interval);
  }, [backups]);

  async function handleRestore(id: string, siteLabel: string) {
    if (!confirm(`"${siteLabel}" sitesinin mevcut dosyaları ve/veya veritabanı bu yedekle DEĞİŞTİRİLECEK. Bu işlem GERİ ALINAMAZ. Devam edilsin mi?`)) return;
    setRestoringId(id);
    try {
      const res = await fetch(`/api/backup/${id}/restore`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Geri yükleme başlatılamadı");
      toast.success("Geri yükleme başlatıldı");
      setExpandedId(id); // canlı logu otomatik aç
      fetchDataSilent();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Geri yükleme başlatılamadı");
    } finally {
      setRestoringId(null);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.siteId) { toast.error("Lütfen bir site seçin"); return; }
    setCreating(true);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // API type: "database" | "files" | "full"
        body: JSON.stringify({ siteId: form.siteId, type: form.type, keepLocal: form.keepLocal }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Hata");
      toast.success("Yedek başlatıldı");
      setForm((f) => ({ ...f, siteId: "" }));
      setTimeout(fetchData, 2000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Yedek alınamadı");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    const rec = backups.find((b) => b.id === id);
    const confirmMsg = rec?.importedFromDrive
      ? "Bu yedek başka bir panelden içe aktarıldı. Silmek sadece bu paneldeki listeden kaldırır; Google Drive'daki gerçek dosyaya dokunulmaz (diğer panellerde görünmeye devam eder). Onaylıyor musunuz?"
      : "Bu yedeği silmek istediğinize emin misiniz? (Google Drive'daki dosya da silinecek)";
    if (!confirm(confirmMsg)) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/backup/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Yedek silindi");
      setBackups((prev) => prev.filter((b) => b.id !== id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Silinemedi");
    } finally {
      setDeletingId(null);
    }
  }

  const completedCount = backups.filter((b) => b.status === "completed").length;
  const failedCount    = backups.filter((b) => b.status === "failed").length;
  const totalSize      = backups.reduce((s, b) => s + (b.sizeBytes ?? 0), 0);

  const filtered = filter === "all" ? backups : backups.filter((b) => b.status === filter);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="overline mb-2">Veri Güvenliği · Google Drive</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Yedekler</h1>
          <p className="text-sm text-zinc-500 mt-1.5">WordPress yedeklerinizi yönetin{driveConfigured && " · Google Drive aktif"}</p>
        </div>
        <Button
          variant="outline" onClick={() => setSettingsOpen(true)}
          className="h-9 text-sm border-white/10 text-zinc-300 hover:bg-white/5 gap-2 shrink-0"
          data-testid="backup-settings-open-btn"
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.5} />
          Yedekleme Ayarları
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: "Toplam Yedek", value: backups.length, icon: Database, color: "text-blue-400", border: "border-blue-500/20 bg-blue-500/5" },
          { label: "Başarılı",     value: completedCount, icon: CheckCircle2, color: "text-emerald-400", border: "border-emerald-500/20 bg-emerald-500/5" },
          { label: "Başarısız",    value: failedCount, icon: AlertCircle, color: failedCount > 0 ? "text-red-400" : "text-zinc-600", border: failedCount > 0 ? "border-red-500/20 bg-red-500/5" : "border-border" },
          { label: "Toplam Boyut", value: formatBytes(totalSize), icon: HardDrive, color: "text-violet-400", border: "border-violet-500/20 bg-violet-500/5" },
        ].map(({ label, value, icon: Icon, color, border }) => (
          <div key={label} className={`${cardCls} ${border} p-5`}>
            <div className={`inline-flex h-8 w-8 items-center justify-center rounded-lg mb-3 ${border}`}>
              <Icon className={`h-4 w-4 ${color}`} strokeWidth={1.5} />
            </div>
            <div className={`text-2xl font-bold ${color}`}>{value}</div>
            <p className="text-xs text-zinc-500 mt-0.5">{label}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* New backup form */}
        <div>
          <h2 className="text-sm font-semibold text-zinc-300 mb-3 font-[family-name:var(--font-heading)]">Manuel Yedek Al</h2>
          <div className={`${cardCls} p-5`}>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400 uppercase tracking-wider">Site</Label>
                <Select value={form.siteId} onValueChange={(v) => setForm((f) => ({ ...f, siteId: v ?? "" }))}>
                  <SelectTrigger data-testid="backup-site-select" className="bg-white/5 border-white/10">
                    <SelectValue placeholder="Site seçin..." />
                  </SelectTrigger>
                  <SelectContent className="bg-accent border-white/10">
                    {sites.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400 uppercase tracking-wider">Tür</Label>
                <Select value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v ?? "full" }))}>
                  <SelectTrigger className="bg-white/5 border-white/10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-accent border-white/10">
                    <SelectItem value="full">Tam Yedek (dosyalar + DB)</SelectItem>
                    <SelectItem value="database">Yalnızca Veritabanı</SelectItem>
                    <SelectItem value="files">Yalnızca Dosyalar</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-start gap-2.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 cursor-pointer hover:bg-white/[0.07] transition-colors">
                <input
                  type="checkbox"
                  checked={form.keepLocal}
                  onChange={(e) => setForm((f) => ({ ...f, keepLocal: e.target.checked }))}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-white/20 bg-white/5 accent-blue-500 cursor-pointer"
                  data-testid="backup-keep-local-checkbox"
                />
                <span className="text-xs text-zinc-400 leading-relaxed">
                  Sunucuya (lokal) da kaydet
                  <span className="block text-[11px] text-zinc-600 mt-0.5">
                    {driveConfigured
                      ? "Google Drive'a zaten yükleniyor — bunu işaretlerseniz ek olarak panel sunucusunda da bir kopya tutulur."
                      : "Google Drive bağlı değil, yedek zaten sadece sunucuda tutulacak."}
                  </span>
                </span>
              </label>
              <Button
                type="submit"
                disabled={creating || !form.siteId}
                className="w-full h-9 text-sm bg-primary hover:bg-primary/90 text-white"
                data-testid="create-backup-btn"
              >
                {creating ? (
                  <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Yedekleniyor...</>
                ) : (
                  <><Plus className="h-3.5 w-3.5 mr-2" strokeWidth={1.5} />Yedek Al</>
                )}
              </Button>
            </form>
          </div>
        </div>

        {/* Backup list */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-zinc-300 font-[family-name:var(--font-heading)]">
              Yedek Geçmişi {backups.length > 0 && <span className="text-zinc-600 font-normal">({backups.length})</span>}
            </h2>
            <div className="flex items-center gap-2">
              <Select value={filter} onValueChange={(v) => setFilter(v ?? "all")}>
                <SelectTrigger className="h-8 text-xs w-36 bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-accent border-white/10">
                  <SelectItem value="all">Tümü</SelectItem>
                  <SelectItem value="completed">Başarılı</SelectItem>
                  <SelectItem value="failed">Başarısız</SelectItem>
                  <SelectItem value="pending">Bekleyen</SelectItem>
                  <SelectItem value="running">Devam Eden</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant="ghost" size="sm" onClick={fetchData} disabled={loading}
                className="h-8 w-8 p-0 text-zinc-500 hover:text-white hover:bg-white/5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2">
              {[...Array(4)].map((_, i) => <div key={i} className="h-14 animate-pulse bg-card rounded-lg" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className={`${cardCls} flex flex-col items-center justify-center py-14 text-zinc-600`}>
              <Database className="h-8 w-8 mb-3 opacity-20" strokeWidth={1} />
              <p className="text-sm">{filter === "all" ? "Henüz yedek yok" : "Filtreyle eşleşen yedek bulunamadı"}</p>
              {filter === "all" && <p className="text-xs text-zinc-700 mt-1">Sol taraftan manuel yedek alabilirsiniz.</p>}
            </div>
          ) : (
            <div className={`${cardCls} overflow-hidden`}>
              {filtered.map((b, i) => (
                <div key={b.id} className={i > 0 ? "border-t border-white/5" : ""} data-testid={`backup-row-${b.id}`}>
                <div
                  className="flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate flex items-center gap-1.5">
                      {b.siteName ?? b.siteDomain ?? b.siteId}
                      {b.importedFromDrive && (
                        <span
                          className="inline-flex items-center gap-1 rounded border border-violet-500/20 bg-violet-500/10 px-1.5 py-0.5 text-[9px] font-medium text-violet-400 shrink-0"
                          title="Bu yedek başka bir panel/makineden Google Drive üzerinden içe aktarıldı"
                          data-testid={`imported-badge-${b.id}`}
                        >
                          <Share2 className="h-2.5 w-2.5" strokeWidth={1.5} />
                          Başka Panelden
                        </span>
                      )}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <span className="font-mono text-[11px] text-zinc-600">
                        {typeLabel[b.type] ?? b.type}
                      </span>
                      {b.sizeBytes ? (
                        <span className="font-mono text-[11px] text-zinc-600">{formatBytes(b.sizeBytes)}</span>
                      ) : null}
                      <span className="font-mono text-[11px] text-zinc-700">
                        {b.createdAt
                          ? new Date(b.createdAt).toLocaleDateString("tr-TR", {
                              day: "2-digit", month: "short", year: "numeric",
                              hour: "2-digit", minute: "2-digit",
                            })
                          : "—"}
                      </span>
                    </div>
                    {b.errorMessage && (
                      <p className="text-[11px] text-red-400 mt-0.5 truncate">{b.errorMessage}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={b.status} />
                    {b.restoreStatus && (
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                          b.restoreStatus === "completed" ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                          : b.restoreStatus === "failed" ? "text-red-400 bg-red-500/10 border-red-500/20"
                          : "text-amber-400 bg-amber-500/10 border-amber-500/20"
                        }`}
                        data-testid={`restore-status-${b.id}`}
                      >
                        {b.restoreStatus === "running" && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                        Geri Yükleme: {b.restoreStatus === "completed" ? "Tamamlandı" : b.restoreStatus === "failed" ? "Başarısız" : "Çalışıyor"}
                      </span>
                    )}
                    {/* İlerleme/hata logu — donma/hata teşhisi için (Faz 21) */}
                    {(b.logs || b.restoreLog) ? (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="ghost" size="sm"
                              className={`h-7 w-7 p-0 ${expandedId === b.id ? "text-emerald-400 bg-emerald-500/10" : "text-zinc-500 hover:text-emerald-400 hover:bg-emerald-500/10"}`}
                              onClick={() => setExpandedId((cur) => (cur === b.id ? null : b.id))}
                              data-testid={`toggle-logs-${b.id}`}
                            />
                          }
                        >
                          {expandedId === b.id ? <ChevronUp className="h-3 w-3" strokeWidth={1.5} /> : <Terminal className="h-3 w-3" strokeWidth={1.5} />}
                        </TooltipTrigger>
                        <TooltipContent>{expandedId === b.id ? "Logları Kapat" : "İşlem Loglarını Gör"}</TooltipContent>
                      </Tooltip>
                    ) : null}
                    {/* Google Drive link */}
                    {b.gdriveWebViewLink && (
                      <IconActionButton
                        icon={ExternalLink}
                        label="Drive'da Görüntüle"
                        className="h-7 w-7"
                        tone="info"
                        onClick={() => window.open(b.gdriveWebViewLink!, "_blank")}
                        testId={`drive-view-${b.id}`}
                      />
                    )}
                    {/* Download — her zaman panel proxy'si üzerinden (Drive'ın eski
                        uc?export=download linki kararsız; hem lokal hem Drive
                        yedekleri için tek, güvenilir indirme noktası) */}
                    {b.status === "completed" && (b.filePath || b.gdriveFileId) ? (
                      <IconActionButton
                        icon={Download}
                        label="Yedeği İndir"
                        className="h-7 w-7"
                        onClick={() => window.open(`/api/backup/${b.id}/download`, "_self")}
                        testId={`download-backup-${b.id}`}
                      />
                    ) : null}
                    {/* Geri Yükle — bu yedeği alınan siteye geri yükler (dosya/DB üzerine yazar) */}
                    {b.status === "completed" && (b.filePath || b.gdriveFileId) ? (
                      <IconActionButton
                        icon={RotateCcw}
                        label="Bu Yedeği Geri Yükle"
                        className="h-7 w-7"
                        tone="warn"
                        loading={restoringId === b.id || b.restoreStatus === "running"}
                        disabled={restoringId === b.id || b.restoreStatus === "running"}
                        onClick={() => handleRestore(b.id, b.siteName ?? b.siteDomain ?? b.siteId)}
                        testId={`restore-backup-${b.id}`}
                      />
                    ) : null}
                    {/* Delete — kazara tıklamayı azaltmak için diğer aksiyonlardan
                        görsel olarak ayrıştırıldı (ince ayraç + soldan boşluk) */}
                    <div className="pl-1 ml-0.5 border-l border-white/10">
                      <IconActionButton
                        icon={Trash2}
                        label="Yedeği Sil"
                        className="h-7 w-7"
                        tone="danger"
                        loading={deletingId === b.id}
                        disabled={deletingId === b.id}
                        onClick={() => handleDelete(b.id)}
                        testId={`delete-backup-${b.id}`}
                      />
                    </div>
                  </div>
                </div>
                {expandedId === b.id && (b.logs || b.restoreLog) && (
                  <div className="px-4 pb-3 space-y-2.5" data-testid={`logs-panel-${b.id}`}>
                    {b.logs && (
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-zinc-600 mb-1">Yedekleme Logları</p>
                        <pre className="terminal-log max-h-48 overflow-y-auto whitespace-pre-wrap">{b.logs}</pre>
                      </div>
                    )}
                    {b.restoreLog && (
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-zinc-600 mb-1">Geri Yükleme Logları</p>
                        <pre className="terminal-log max-h-48 overflow-y-auto whitespace-pre-wrap" data-testid={`restore-log-${b.id}`}>{b.restoreLog}</pre>
                      </div>
                    )}
                  </div>
                )}
                </div>
              ))}
            </div>
          )}

          {/* Faz 22 — çapraz panel görünürlüğü: Drive'da bulunan ama bu panelde
              yönetilen bir siteye eşleşmeyen (başka bir panel/makinede yönetilen
              domain'e ait) yedekler — salt-okunur, sadece görüntüle/indir. */}
          {unmatchedRemote.length > 0 && (
            <div className="mt-6" data-testid="unmatched-remote-section">
              <div className="flex items-center gap-1.5 mb-3">
                <Share2 className="h-3.5 w-3.5 text-zinc-500" strokeWidth={1.5} />
                <h2 className="text-sm font-semibold text-zinc-300 font-[family-name:var(--font-heading)]">
                  Eşleşmeyen Uzak Yedekler <span className="text-zinc-600 font-normal">({unmatchedRemote.length})</span>
                </h2>
                <span title="Aynı Google Drive hesabına başka bir panel/makineden yüklenmiş ama bu panelde eşleşen bir siteye sahip olmayan yedekler. Sadece görüntülenebilir/indirilebilir.">
                  <HelpCircle className="h-3.5 w-3.5 text-zinc-600" strokeWidth={1.5} />
                </span>
              </div>
              <div className={`${cardCls} overflow-hidden`}>
                {unmatchedRemote.map((f, i) => (
                  <div
                    key={f.fileId}
                    className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-white/5" : ""}`}
                    data-testid={`unmatched-remote-row-${f.fileId}`}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-zinc-300 truncate" title={f.name}>
                        {f.domainGuess.replace(/_/g, ".")}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="font-mono text-[11px] text-zinc-600">{typeLabel[f.type] ?? f.type}</span>
                        {f.sizeBytes ? (
                          <span className="font-mono text-[11px] text-zinc-600">{formatBytes(f.sizeBytes)}</span>
                        ) : null}
                        <span className="font-mono text-[11px] text-zinc-700">
                          {new Date(f.createdAt).toLocaleDateString("tr-TR", {
                            day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-600 mt-0.5">Bu panelde bu domain'e ait bir site yönetilmiyor.</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <IconActionButton
                        icon={ExternalLink}
                        label="Drive'da Görüntüle"
                        className="h-7 w-7"
                        tone="info"
                        onClick={() => window.open(f.webViewLink, "_blank")}
                        testId={`drive-view-unmatched-${f.fileId}`}
                      />
                      <IconActionButton
                        icon={Download}
                        label="Yedeği İndir"
                        className="h-7 w-7"
                        onClick={() => window.open(`/api/backup/drive/${f.fileId}/download?name=${encodeURIComponent(f.name)}`, "_self")}
                        testId={`download-unmatched-${f.fileId}`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Yedekleme Ayarları modülü (Faz 23) ── */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="bg-card border-white/10 max-w-lg" data-testid="backup-settings-dialog">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)] flex items-center gap-2">
              <Settings className="h-4 w-4 text-zinc-400" strokeWidth={1.5} />
              Yedekleme Ayarları
            </DialogTitle>
          </DialogHeader>

          {loadingSettings ? (
            <div className="h-64 animate-pulse bg-white/5 rounded-lg" />
          ) : (
            <div className="space-y-5 pt-1">
              {/* Otomatik Yedekleme aç/kapa */}
              <label className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/5 px-3.5 py-3 cursor-pointer hover:bg-white/[0.07] transition-colors">
                <div>
                  <p className="text-sm font-medium text-white">Otomatik Yedekleme</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">Kapatılırsa yalnızca manuel yedek alınabilir.</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.backupEnabled}
                  onChange={(e) => setSettings((s) => ({ ...s, backupEnabled: e.target.checked }))}
                  className="h-4 w-7 shrink-0 rounded-full border-white/20 bg-white/10 accent-blue-500 cursor-pointer"
                  data-testid="backup-enabled-toggle"
                />
              </label>

              {/* Zamanlama */}
              <div className="space-y-2">
                <Label className={labelCls}>Zamanlama</Label>
                <div className="flex flex-wrap gap-1.5">
                  {CRON_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setSettings((s) => ({ ...s, backupCron: p.value }))}
                      className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        settings.backupCron === p.value
                          ? "border-primary/40 bg-primary/15 text-blue-300"
                          : "border-white/10 bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10"
                      }`}
                      data-testid={`cron-preset-${p.value.replace(/[^a-z0-9]/gi, "-")}`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <Input
                  value={settings.backupCron}
                  onChange={(e) => setSettings((s) => ({ ...s, backupCron: e.target.value }))}
                  placeholder="0 2 * * *"
                  className={`${inputCls} font-mono`}
                  data-testid="backup-cron-input"
                />
                <p className="text-[11px] text-zinc-500">
                  Standart cron formatı (dakika saat gün ay haftanın-günü). Yukarıdaki hazır seçeneklerden birini
                  seçebilir veya tam olarak istediğiniz zamanı buraya yazabilirsiniz.
                </p>
              </div>

              {/* Saklama süresi + Maksimum limit */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className={labelCls}>Saklama Süresi (gün)</Label>
                  <Input
                    type="number" min={0}
                    value={settings.backupRetentionDays}
                    onChange={(e) => setSettings((s) => ({ ...s, backupRetentionDays: e.target.value }))}
                    placeholder="Sınırsız"
                    className={inputCls}
                    data-testid="backup-retention-days-input"
                  />
                  <p className="text-[11px] text-zinc-600">0 veya boş = sınırsız</p>
                </div>
                <div className="space-y-1.5">
                  <Label className={labelCls}>Maksimum Yedek (site başına)</Label>
                  <Input
                    type="number" min={0}
                    value={settings.backupMaxCount}
                    onChange={(e) => setSettings((s) => ({ ...s, backupMaxCount: e.target.value }))}
                    placeholder="Sınırsız"
                    className={inputCls}
                    data-testid="backup-max-count-input"
                  />
                  <p className="text-[11px] text-zinc-600">0 veya boş = sınırsız</p>
                </div>
              </div>
              <p className="text-[11px] text-zinc-600 -mt-2">
                İkisi de girilirse: süresi geçen VEYA limiti aşan yedekler (hangisi önce gerçekleşirse) otomatik silinir.
              </p>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/5">
                <Button variant="outline" onClick={() => setSettingsOpen(false)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">
                  İptal
                </Button>
                <Button onClick={saveSettings} disabled={savingSettings} className="bg-primary hover:bg-primary/90 text-white gap-1.5" data-testid="backup-settings-save-btn">
                  {savingSettings ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Kaydet
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
