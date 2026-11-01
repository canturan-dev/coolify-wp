"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ServerIcon, CheckCircle, XCircle, ArrowRight, Loader2,
  Database, FolderOpen, Globe, Rocket, Link, Check, Clock,
  ArrowUpDown,
} from "lucide-react";

/* ─── Types ───────────────────────────────────────────────── */
interface PleskSite {
  domain: string; path: string; dbName: string;
  dbUser: string; dbPassword: string; dbHost: string;
}

interface MigrationJob {
  id: string; siteId?: string | null; sourceDomain: string;
  sourceHost?: string; sourceUser?: string;
  status: "pending" | "queued" | "connecting" | "deploying" | "copying_db" | "copying_files" | "updating_urls" | "completed" | "failed";
  progress: number; logs?: string | null; errorMessage?: string | null;
  createdAt?: string; completedAt?: string | null;
}

type StepStatus = "idle" | "loading" | "success" | "error";

/* ─── Migration Adımları ──────────────────────────────────── */
const MIGRATION_STEPS = [
  { id: "connecting",    label: "SSH Bağlantısı",              description: "Plesk'e SSH ile bağlanılıyor",                icon: ServerIcon,  minProgress: 0,   maxProgress: 19  },
  { id: "deploying",     label: "Paylaşımlı Container Hazırlığı", description: "OLS vhost + shared MySQL hazırlanıyor",    icon: Rocket,      minProgress: 20,  maxProgress: 39  },
  { id: "copying_db",    label: "Veritabanı Kopyalama",         description: "Veritabanı aktarılıyor",                     icon: Database,    minProgress: 40,  maxProgress: 64  },
  { id: "copying_files", label: "Dosya Kopyalama",              description: "wp-content aktarılıyor",                     icon: FolderOpen,  minProgress: 65,  maxProgress: 84  },
  { id: "updating_urls", label: "Son Ayarlar",                  description: "wp-config.php + domain routing tamamlanıyor", icon: Link,       minProgress: 85,  maxProgress: 99  },
  { id: "completed",     label: "Tamamlandı",            description: "Migrasyon başarıyla tamamlandı",             icon: Check,       minProgress: 100, maxProgress: 100 },
] as const;

function getStepState(step: (typeof MIGRATION_STEPS)[number], job: MigrationJob): "pending" | "active" | "done" | "failed" {
  if (job.status === "queued") return "pending";
  if (job.status === "failed") return job.progress >= step.minProgress ? "failed" : "pending";
  if (job.progress >= step.maxProgress + (step.id === "completed" ? 0 : 1)) return "done";
  if (job.progress >= step.minProgress) return "active";
  return "pending";
}

function getSubLabel(job: MigrationJob): string {
  const p = job.progress;
  if (job.status === "queued") return "Sırada bekliyor...";
  if (job.status === "connecting") return "Plesk'e bağlanılıyor...";
  if (job.status === "deploying") return "Paylaşımlı container hazırlanıyor...";
  if (job.status === "copying_db" && p <= 50) return "Veritabanı dışa aktarılıyor...";
  if (job.status === "copying_db") return "Veritabanı içe aktarılıyor...";
  if (job.status === "copying_files" && p <= 72) return "Dosyalar dışa aktarılıyor...";
  if (job.status === "copying_files") return "Dosyalar içe aktarılıyor...";
  if (job.status === "updating_urls") return "wp-config.php ve domain routing ayarlanıyor...";
  if (job.status === "completed") return "Tamamlandı!";
  if (job.status === "failed") return "Hata oluştu";
  return "Başlıyor...";
}

/* ─── Job Kartı ───────────────────────────────────────────── */
function JobCard({ job }: { job: MigrationJob }) {
  const isFailed = job.status === "failed";
  const isCompleted = job.status === "completed";
  const isQueued = job.status === "queued";
  const isActive = !isFailed && !isCompleted && !isQueued;
  const logLines = (job.logs ?? "").split("\n").filter(Boolean);
  const visibleLogLines = logLines.slice(-80);

  const borderCls = isFailed
    ? "border-red-500/20 bg-red-500/5"
    : isCompleted
    ? "border-emerald-500/20 bg-emerald-500/5"
    : isQueued
    ? "border-border"
    : "border-blue-500/20 bg-blue-500/5";

  return (
    <div className={`rounded-lg border p-4 space-y-4 transition-all ${borderCls}`} data-testid={`job-card-${job.id}`}>
      {/* Başlık */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold font-[family-name:var(--font-mono)]">{job.sourceDomain}</p>
          <p className="text-xs text-zinc-500 mt-0.5">{getSubLabel(job)}</p>
        </div>
        <div className="flex items-center gap-2">
          {isActive && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />}
          <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-medium ${
            isFailed    ? "text-red-400 bg-red-500/10 border-red-500/20" :
            isCompleted ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" :
            isQueued    ? "text-zinc-500 bg-white/5 border-white/10" :
                          "text-blue-400 bg-blue-500/10 border-blue-500/20"
          }`}>
            {isCompleted ? "Tamamlandı" : isFailed ? "Başarısız" : isQueued ? "Sırada" : `%${job.progress}`}
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="w-full bg-white/5 rounded-full h-1 overflow-hidden">
        <div
          className={`h-1 rounded-full transition-all duration-700 ${
            isFailed ? "bg-red-500" : isCompleted ? "bg-emerald-500" : "bg-blue-500"
          }`}
          style={{ width: `${job.progress}%` }}
        />
      </div>

      {/* Adım zinciri */}
      <div className="space-y-0.5">
        {MIGRATION_STEPS.map((step, idx) => {
          const state = getStepState(step, job);
          const Icon = step.icon;
          return (
            <div key={step.id} className="flex items-start gap-3">
              <div className="flex flex-col items-center">
                <div className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-all ${
                  state === "done"    ? "border-emerald-500 bg-emerald-500 text-white" :
                  state === "active"  ? "border-blue-500 bg-blue-500 text-white" :
                  state === "failed"  ? "border-red-500 bg-red-500 text-white" :
                                        "border-white/10 bg-white/5 text-zinc-600"
                }`}>
                  {state === "done"   ? <CheckCircle className="h-3.5 w-3.5" /> :
                   state === "failed" ? <XCircle className="h-3.5 w-3.5" /> :
                   state === "active" ? <Loader2 className="h-3 w-3 animate-spin" /> :
                                        <Icon className="h-3 w-3" />}
                </div>
                {idx < MIGRATION_STEPS.length - 1 && (
                  <div className={`w-px h-4 ${state === "done" ? "bg-emerald-500/40" : "bg-white/8"}`} />
                )}
              </div>
              <div className="pb-0 pt-0.5 flex-1 min-w-0">
                <p className={`text-xs font-medium leading-tight ${
                  state === "pending" ? "text-zinc-600" :
                  state === "active"  ? "text-white" :
                  state === "done"    ? "text-emerald-400" :
                                        "text-red-400"
                }`}>{step.label}</p>
                {(state === "active" || state === "failed") && (
                  <p className="text-[10px] text-zinc-500 mt-0.5 truncate">{step.description}</p>
                )}
              </div>
              {state === "done" && <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />}
            </div>
          );
        })}
      </div>

      {/* Hata mesajı */}
      {job.errorMessage && (
        <div className="rounded-md bg-red-500/10 border border-red-500/20 px-3 py-2">
          <p className="text-[10px] font-medium text-red-400">Hata:</p>
          <p className="text-[10px] text-red-400/80 mt-0.5 break-all">{job.errorMessage}</p>
        </div>
      )}

      {/* Log detayları */}
      <details className="rounded-md border border-border bg-card">
        <summary className="cursor-pointer list-none px-3 py-2 text-xs font-medium text-zinc-400 flex items-center justify-between hover:text-white transition-colors">
          <span>Detaylı Loglar</span>
          <span className="text-zinc-600">{logLines.length > 0 ? `${logLines.length} satır` : "Henüz log yok"}</span>
        </summary>
        <div className="border-t border-border px-3 py-2 space-y-2">
          {logLines.length > 0 ? (
            <pre className="terminal-log max-h-52 overflow-auto whitespace-pre-wrap break-words">
              {visibleLogLines.join("\n")}
            </pre>
          ) : (
            <p className="text-[10px] text-zinc-600">Henüz log bulunmuyor.</p>
          )}
          <div className="grid grid-cols-1 gap-0.5 text-[10px] text-zinc-600 font-[family-name:var(--font-mono)]">
            <p>ID: {job.id}</p>
            {job.createdAt && <p>Başlangıç: {new Date(job.createdAt).toLocaleString("tr-TR")}</p>}
            {job.sourceHost && <p>Kaynak: {job.sourceHost}</p>}
          </div>
        </div>
      </details>

      {isCompleted && job.completedAt && (
        <p className="text-[10px] text-zinc-600">
          Tamamlanma: {new Date(job.completedAt).toLocaleString("tr-TR")}
        </p>
      )}
    </div>
  );
}

/* ─── Adım Başlığı ────────────────────────────────────────── */
function StepHeader({ num, title, sub }: { num: number; title: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/20 border border-blue-500/30 text-[11px] font-bold text-blue-400 shrink-0">
        {num}
      </div>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        {sub && <p className="text-[11px] text-zinc-500 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

/* ─── Ana Sayfa ───────────────────────────────────────────── */
export default function MigrationPage() {
  const [conn, setConn] = useState({ host: "", username: "root", password: "", port: 22 });
  const [testStatus, setTestStatus] = useState<StepStatus>("idle");
  const [sites, setSites] = useState<PleskSite[]>([]);
  const [listStatus, setListStatus] = useState<StepStatus>("idle");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [stackConnected, setStackConnected] = useState<boolean | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [jobs, setJobs] = useState<MigrationJob[]>([]);

  useEffect(() => {
    fetch("/api/hosting-stack").then((r) => r.json()).then((d) => setStackConnected(!!d.configured)).catch(() => setStackConnected(false));
    fetch("/api/migration").then((r) => r.json()).then((data) => {
      if (Array.isArray(data)) setJobs(data as MigrationJob[]);
    }).catch(() => {});
  }, []);

  const pollJobs = useCallback(async () => {
    const active = jobs.filter((j) => j.status !== "completed" && j.status !== "failed");
    if (active.length === 0) return;
    try {
      const updated = await Promise.all(
        active.map((j) => fetch(`/api/migration?jobId=${j.id}`).then((r) => (r.ok ? r.json() : null)))
      );
      // Yalnızca geçerli job kayıtlarını id ile birleştir — istek sürerken eklenen
      // (yeni başlatılan) veya temizlenen job'lar eski yanıtla ezilmesin.
      const byId = new Map<string, MigrationJob>();
      for (const u of updated as Array<MigrationJob | { error?: string } | null>) {
        if (u && "id" in u && u.id) byId.set(u.id, u);
      }
      setJobs((prev) => prev.map((j) => byId.get(j.id) ?? j));
    } catch { /* geçici ağ hatası — bir sonraki turda tekrar denenir */ }
  }, [jobs]);

  useEffect(() => {
    if (!jobs.some((j) => j.status !== "completed" && j.status !== "failed")) return;
    const t = setInterval(pollJobs, 2000);
    return () => clearInterval(t);
  }, [jobs, pollJobs]);

  async function handleTest() {
    setTestStatus("loading");
    try {
      const res = await fetch("/api/migration", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...conn, action: "test" }),
      });
      const data = await res.json();
      if (data.success) { setTestStatus("success"); toast.success("SSH bağlantısı başarılı!"); }
      else throw new Error(data.error ?? "SSH bağlantısı kurulamadı");
    } catch (err) {
      setTestStatus("error");
      toast.error(err instanceof Error ? err.message : "Bağlantı hatası");
    }
  }

  async function handleListSites() {
    setListStatus("loading");
    try {
      const res = await fetch("/api/migration", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...conn, action: "list" }),
      });
      const data = await res.json();
      if (data.sites) {
        setSites(data.sites); setSelected(new Set()); setListStatus("success");
        toast.success(`${data.sites.length} WordPress sitesi bulundu`);
      } else throw new Error(data.error);
    } catch (err) {
      setListStatus("error");
      toast.error(err instanceof Error ? err.message : "Site listesi alınamadı");
    }
  }

  function toggleSite(path: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  }

  function toggleAll() {
    setSelected(selected.size === sites.length ? new Set() : new Set(sites.map((s) => s.path)));
  }

  async function handleMigrate() {
    if (!stackConnected) {
      toast.error("Paylaşımlı Hosting Container bağlı değil. Önce Ayarlar > Paylaşımlı Hosting'den bağlayın."); return;
    }
    const toMigrate = sites.filter((s) => selected.has(s.path));
    setMigrating(true);
    try {
      const res = await fetch("/api/migration", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...conn, action: "migrate", sites: toMigrate }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setJobs((prev) => [
        ...prev,
        ...data.jobs.map((j: { jobId: string; domain: string }) => ({
          id: j.jobId, sourceDomain: j.domain, status: "pending", progress: 0,
        })),
      ]);
      toast.success(`${toMigrate.length} site için migrasyon başlatıldı`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Migrasyon başlatılamadı");
    } finally {
      setMigrating(false);
    }
  }

  const activeCount    = jobs.filter((j) => j.status !== "completed" && j.status !== "failed" && j.status !== "queued").length;
  const queuedCount    = jobs.filter((j) => j.status === "queued").length;
  const completedCount = jobs.filter((j) => j.status === "completed").length;
  const failedCount    = jobs.filter((j) => j.status === "failed").length;

  const inputCls = "bg-white/5 border-white/10 h-9 text-sm focus:border-blue-500/50";
  const labelCls = "text-[11px] text-zinc-500 uppercase tracking-wider";

  return (
    <div className="space-y-5 max-w-3xl">
      {/* Sayfa Başlığı */}
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600/20 border border-blue-500/30">
          <ArrowUpDown className="h-4 w-4 text-blue-400" strokeWidth={1.5} />
        </div>
        <div>
          <p className="overline mb-1.5">Taşıma · Plesk → Paylaşımlı Container</p>
          <h1 className="text-2xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Plesk Migration</h1>
          <p className="text-xs text-zinc-500 mt-1">Plesk sunucunuzdaki WordPress sitelerini Paylaşımlı Hosting Container&apos;a taşıyın</p>
        </div>
      </div>

      {/* Adım 1: Bağlantı */}
      <div className="bg-card border border-border rounded-lg overflow-hidden" data-testid="step-ssh">
        <StepHeader num={1} title="Plesk Sunucu Bağlantısı" sub="SSH root erişim bilgilerini girin" />
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className={labelCls}>Sunucu IP / Host</Label>
              <Input className={inputCls} placeholder="192.168.1.1" value={conn.host}
                onChange={(e) => setConn({ ...conn, host: e.target.value })}
                data-testid="ssh-host-input" />
            </div>
            <div className="space-y-1.5">
              <Label className={labelCls}>SSH Port</Label>
              <Input className={inputCls} type="number" placeholder="22" value={conn.port}
                onChange={(e) => setConn({ ...conn, port: Number(e.target.value) })}
                data-testid="ssh-port-input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className={labelCls}>Kullanıcı</Label>
              <Input className={inputCls} value={conn.username}
                onChange={(e) => setConn({ ...conn, username: e.target.value })}
                data-testid="ssh-user-input" />
            </div>
            <div className="space-y-1.5">
              <Label className={labelCls}>Şifre</Label>
              <Input className={inputCls} type="password" placeholder="SSH şifresi" value={conn.password}
                onChange={(e) => setConn({ ...conn, password: e.target.value })}
                data-testid="ssh-password-input" />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              onClick={handleTest}
              disabled={!conn.host || !conn.password || testStatus === "loading"}
              variant="outline"
              className="border-white/10 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white"
              data-testid="test-connection-btn"
            >
              {testStatus === "loading"
                ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                : <ServerIcon className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
              Bağlantıyı Test Et
            </Button>
            {testStatus === "success" && (
              <span className="flex items-center gap-1.5 text-xs text-emerald-400">
                <CheckCircle className="h-3.5 w-3.5" strokeWidth={1.5} /> Bağlantı başarılı
              </span>
            )}
            {testStatus === "error" && (
              <span className="flex items-center gap-1.5 text-xs text-red-400">
                <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} /> Bağlantı başarısız
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Adım 2: Siteleri Tara */}
      {testStatus === "success" && (
        <div className="bg-card border border-border rounded-lg overflow-hidden" data-testid="step-scan">
          <StepHeader num={2} title="WordPress Sitelerini Tara" sub="Plesk'teki tüm WP sitelerini otomatik tespit eder" />
          <div className="p-5">
            <Button
              onClick={handleListSites}
              disabled={listStatus === "loading"}
              className="bg-primary hover:bg-primary/90 text-white"
              data-testid="scan-sites-btn"
            >
              {listStatus === "loading"
                ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                : <ArrowRight className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
              Siteleri Tara
            </Button>
          </div>
        </div>
      )}

      {/* Adım 3: Site Seçimi & Coolify Hedef */}
      {sites.length > 0 && (
        <div className="bg-card border border-border rounded-lg overflow-hidden" data-testid="step-select">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/20 border border-blue-500/30 text-[11px] font-bold text-blue-400 shrink-0">3</div>
              <div>
                <p className="text-sm font-semibold">{sites.length} Site Bulundu</p>
                <p className="text-[11px] text-zinc-500">Taşınacakları seçin</p>
              </div>
            </div>
            <button
              onClick={toggleAll}
              className="text-xs text-zinc-400 hover:text-white transition-colors"
              data-testid="toggle-all-btn"
            >
              {selected.size === sites.length ? "Seçimi Kaldır" : "Tümünü Seç"}
            </button>
          </div>

          <div className="p-4 space-y-2">
            {sites.map((site) => (
              <div
                key={site.path}
                onClick={() => toggleSite(site.path)}
                data-testid={`site-select-${site.path}`}
                className={`flex items-center justify-between rounded-md border p-3 cursor-pointer transition-all ${
                  selected.has(site.path)
                    ? "border-blue-500/30 bg-blue-500/5"
                    : "border-border hover:border-white/20 hover:bg-white/3"
                }`}
              >
                <div>
                  <p className="text-sm font-medium font-[family-name:var(--font-mono)]">{site.domain}</p>
                  <p className="text-[10px] text-zinc-500 mt-0.5">DB: {site.dbName}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-[10px] text-zinc-600 font-[family-name:var(--font-mono)] max-w-[260px] truncate" title={site.path}>
                    {site.path}
                  </span>
                  <div className={`h-4 w-4 rounded border flex items-center justify-center transition-all ${
                    selected.has(site.path)
                      ? "border-blue-500 bg-blue-500"
                      : "border-white/20"
                  }`}>
                    {selected.has(site.path) && <Check className="h-2.5 w-2.5 text-white" />}
                  </div>
                </div>
              </div>
            ))}

            {/* Paylaşımlı Container'a taşıma onayı */}
            {selected.size > 0 && (
              <div className="pt-4 mt-2 space-y-4 border-t border-border">
                <div className="flex items-center gap-2">
                  <Globe className="h-3.5 w-3.5 text-blue-400" strokeWidth={1.5} />
                  <p className="text-xs font-medium text-zinc-300">Paylaşımlı Hosting Container&apos;a taşınacak</p>
                </div>

                {stackConnected === false && (
                  <div className="rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300" data-testid="migration-stack-not-connected-warning">
                    Paylaşımlı Hosting Container henüz bağlı değil. Önce Ayarlar &gt; Paylaşımlı Hosting sayfasından bağlayın.
                  </div>
                )}

                <p className="text-[11px] text-zinc-500">
                  Seçilen sitelerin mevcut yönetici hesabı ve tüm içerikleri (veritabanı + wp-content) olduğu gibi
                  Paylaşımlı Container&apos;a aktarılır. Ayrıca WP admin bilgisi girmenize gerek yok.
                </p>

                <Button
                  onClick={handleMigrate}
                  disabled={migrating || !stackConnected}
                  className="w-full bg-primary hover:bg-primary/90 text-white font-medium"
                  data-testid="start-migration-btn"
                >
                  {migrating
                    ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    : <ArrowRight className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
                  {migrating ? "Başlatılıyor..." : `${selected.size} Siteyi Paylaşımlı Container'a Taşı`}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Adım 4: Migrasyon Akışı */}
      {jobs.length > 0 && (
        <div className="space-y-4" data-testid="migration-jobs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/20 border border-blue-500/30 text-[11px] font-bold text-blue-400 shrink-0">4</div>
              <h2 className="text-sm font-semibold">Migrasyon Akışı</h2>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              {activeCount > 0 && (
                <span className="flex items-center gap-1 text-blue-400">
                  <Loader2 className="h-3 w-3 animate-spin" /> {activeCount} çalışıyor
                </span>
              )}
              {queuedCount > 0 && (
                <span className="flex items-center gap-1 text-zinc-500">
                  <Clock className="h-3 w-3" strokeWidth={1.5} /> {queuedCount} sırada
                </span>
              )}
              {completedCount > 0 && (
                <span className="flex items-center gap-1 text-emerald-400">
                  <CheckCircle className="h-3 w-3" strokeWidth={1.5} /> {completedCount} tamamlandı
                </span>
              )}
              {failedCount > 0 && (
                <span className="flex items-center gap-2 text-red-400">
                  <span className="flex items-center gap-1">
                    <XCircle className="h-3 w-3" strokeWidth={1.5} /> {failedCount} başarısız
                  </span>
                  <button
                    onClick={async () => {
                      try {
                        const res = await fetch("/api/migration?scope=failed", { method: "DELETE" });
                        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Temizlenemedi");
                        setJobs((prev) => prev.filter((j) => j.status !== "failed"));
                        toast.success("Başarısız işler temizlendi");
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Temizlenemedi");
                      }
                    }}
                    className="text-[10px] underline underline-offset-2 hover:text-red-300 transition-colors"
                    data-testid="clear-failed-btn"
                  >
                    Temizle
                  </button>
                </span>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {jobs.map((job) => <JobCard key={job.id} job={job} />)}
          </div>
        </div>
      )}
    </div>
  );
}
