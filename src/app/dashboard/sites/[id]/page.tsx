"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter, usePathname, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Globe, Puzzle, Palette, RefreshCw, Wrench, ExternalLink, Power, PowerOff,
  Trash2, Download, Search, Eye, EyeOff, Key, Loader2, CheckCircle,
  AlertTriangle, ArrowLeft, Database, Zap, ServerCrash, Wifi, WifiOff, FileText,
  FolderOpen, ShieldCheck, ShieldOff, Calendar, Fingerprint,
} from "lucide-react";
import Link from "next/link";
import FileManager from "@/components/file-manager";
import DebugLogTab from "@/components/debug-log-tab";
import ChangeDomainDialog from "@/components/change-domain-dialog";
import { IconActionButton } from "@/components/icon-action-button";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";

/* ─── Types ──────────────────────────────────────────────── */
interface SiteInfo {
  domain: string; name: string; status: string; phpVersion: string | null;
  wpVersion: string | null; userCount: number; pluginCount: number;
}
interface Plugin { name: string; title?: string; status: string; update: string; version: string; update_version?: string; }
interface Theme { name: string; title?: string; status: string; update: string; version: string; update_version?: string; }
interface Updates { core: { version: string; update_type: string }[]; plugins: { name: string; version: string; update_version: string; title?: string }[]; themes: { name: string; version: string; update_version: string; title?: string }[]; }
interface MaintenanceStatus { maintenanceActive: boolean; searchIndexEnabled: boolean; }
interface WpUser { ID: string; user_login: string; display_name: string; user_email: string; roles: string; }
interface CacheStatus { pageCacheActive: boolean; objectCacheActive: boolean; redisConnected: boolean; redisReachable: boolean; redisStatusDetail: string; redisConfigured: boolean; }
interface DbInfo { dbName: string; dbUser: string | null; dbPassword: string | null; dbHost: string; pmaUrl: string | null; }

/* ─── Status Badge ──────────────────────────────────────── */
function PluginBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    active:   { label: "Aktif",   cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
    inactive: { label: "Pasif",   cls: "text-zinc-400 bg-white/5 border-white/10" },
    must_use: { label: "Zorunlu", cls: "text-blue-400 bg-blue-500/10 border-blue-500/20" },
    drop_in:  { label: "Drop-in", cls: "text-violet-400 bg-violet-500/10 border-violet-500/20" },
  };
  const v = map[status] ?? { label: status, cls: "" };
  return <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-medium ${v.cls}`}>{v.label}</span>;
}

/* ─── Main Page ───────────────────────────────────────────── */
export default function SiteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => searchParams.get("tab") || "plugins");

  const [info, setInfo] = useState<SiteInfo | null>(null);
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [updates, setUpdates] = useState<Updates | null>(null);
  const [maintenance, setMaintenance] = useState<MaintenanceStatus | null>(null);
  const [cacheStatus, setCacheStatus] = useState<CacheStatus | null>(null);
  const [dbInfo, setDbInfo] = useState<DbInfo | null>(null);
  const [loadingDb, setLoadingDb] = useState(false);
  const [showDbPass, setShowDbPass] = useState(false);

  const [loadingInfo, setLoadingInfo] = useState(true);
  const [loadingPlugins, setLoadingPlugins] = useState(false);
  const [loadingThemes, setLoadingThemes] = useState(false);
  const [loadingUpdates, setLoadingUpdates] = useState(false);
  const [loadingMaintenance, setLoadingMaintenance] = useState(false);
  const [loadingCache, setLoadingCache] = useState(false);

  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [cacheAction, setCacheAction] = useState<string | null>(null);
  const [cacheLogs, setCacheLogs] = useState<string[]>([]);

  const [installPluginOpen, setInstallPluginOpen] = useState(false);
  const [installSlug, setInstallSlug] = useState("");
  const [pluginSearch, setPluginSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ type: "plugin" | "theme"; slug: string; name: string } | null>(null);
  const [resetPassOpen, setResetPassOpen] = useState(false);
  const [resetForm, setResetForm] = useState({ username: "", password: "" });
  const [showPass, setShowPass] = useState(false);
  const [wpUsers, setWpUsers] = useState<WpUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  /* ── Fetches ── */
  const fetchInfo = useCallback(async () => {
    setLoadingInfo(true);
    try {
      const res = await fetch(`/api/sites/${id}/info`);
      if (!res.ok) throw new Error((await res.json()).error);
      setInfo(await res.json());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Site bilgisi alınamadı"); }
    finally { setLoadingInfo(false); }
  }, [id]);

  const fetchPlugins = useCallback(async () => {
    setLoadingPlugins(true);
    try {
      const res = await fetch(`/api/sites/${id}/plugins`);
      if (!res.ok) throw new Error((await res.json()).error);
      setPlugins(await res.json());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Eklentiler yüklenemedi"); }
    finally { setLoadingPlugins(false); }
  }, [id]);

  const fetchThemes = useCallback(async () => {
    setLoadingThemes(true);
    try {
      const res = await fetch(`/api/sites/${id}/themes`);
      if (!res.ok) throw new Error((await res.json()).error);
      setThemes(await res.json());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Temalar yüklenemedi"); }
    finally { setLoadingThemes(false); }
  }, [id]);

  const fetchUpdates = useCallback(async () => {
    setLoadingUpdates(true);
    try {
      const res = await fetch(`/api/sites/${id}/updates`);
      if (!res.ok) throw new Error((await res.json()).error);
      setUpdates(await res.json());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Güncellemeler yüklenemedi"); }
    finally { setLoadingUpdates(false); }
  }, [id]);

  const fetchMaintenance = useCallback(async () => {
    setLoadingMaintenance(true);
    try {
      const res = await fetch(`/api/sites/${id}/maintenance`);
      if (!res.ok) throw new Error((await res.json()).error);
      setMaintenance(await res.json());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Araç durumu alınamadı"); }
    finally { setLoadingMaintenance(false); }
  }, [id]);

  const fetchCacheStatus = useCallback(async () => {
    setLoadingCache(true);
    try {
      const res = await fetch(`/api/sites/${id}/cache`);
      if (!res.ok) throw new Error((await res.json()).error);
      setCacheStatus(await res.json());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Önbellek durumu alınamadı"); }
    finally { setLoadingCache(false); }
  }, [id]);

  const fetchDbInfo = useCallback(async () => {
    setLoadingDb(true);
    try {
      const res = await fetch(`/api/sites/${id}/database`);
      if (!res.ok) throw new Error((await res.json()).error);
      setDbInfo(await res.json());
    } catch (e) { toast.error(e instanceof Error ? e.message : "Veritabanı bilgisi alınamadı"); }
    finally { setLoadingDb(false); }
  }, [id]);

  useEffect(() => { queueMicrotask(() => { fetchInfo(); fetchPlugins(); }); }, [fetchInfo, fetchPlugins]);

  // Deep-link: sayfa doğrudan ?tab=... ile açıldıysa o sekmenin verisini de çek
  // (Faz 27'de sadece "plugins" mount'ta çekiliyordu, URL'den gelen sekme boş kalıyordu).
  useEffect(() => { if (activeTab !== "plugins") handleTabChange(activeTab); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function handleTabChange(value: string) {
    setActiveTab(value);
    router.replace(`${pathname}?tab=${value}`, { scroll: false });
    if (value === "plugins" && plugins.length === 0 && !loadingPlugins) fetchPlugins();
    if (value === "themes" && themes.length === 0 && !loadingThemes) fetchThemes();
    if (value === "updates" && !updates && !loadingUpdates) fetchUpdates();
    if (value === "tools" && !maintenance && !loadingMaintenance) fetchMaintenance();
    if (value === "cache" && !cacheStatus && !loadingCache) fetchCacheStatus();
    if (value === "database" && !dbInfo && !loadingDb) fetchDbInfo();
  }

  /* ── Plugin actions ── */
  async function pluginAction(slug: string, action: "activate" | "deactivate" | "update") {
    setActionLoading(`plugin-${action}-${slug}`);
    try {
      const res = await fetch(`/api/sites/${id}/plugins`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, action }) });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success(action === "activate" ? "Eklenti aktif edildi" : action === "deactivate" ? "Eklenti devre dışı bırakıldı" : "Eklenti güncellendi");
      fetchPlugins();
      // Güncelleme sayacı/sekmesi eski kalmasın (yüklendiyse yenile)
      if (action === "update" && updates) fetchUpdates();
    } catch (e) { toast.error(e instanceof Error ? e.message : "İşlem başarısız"); }
    finally { setActionLoading(null); }
  }

  async function installPlugin() {
    if (!installSlug.trim() || actionLoading === "install-plugin") return;
    setActionLoading("install-plugin");
    try {
      const res = await fetch(`/api/sites/${id}/plugins`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: installSlug.trim() }) });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Eklenti yüklendi ve aktif edildi");
      setInstallPluginOpen(false); setInstallSlug(""); fetchPlugins();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Eklenti yüklenemedi"); }
    finally { setActionLoading(null); }
  }

  async function deleteItem() {
    if (!deleteTarget) return;
    setActionLoading(`delete-${deleteTarget.slug}`);
    try {
      const url = `/api/sites/${id}/${deleteTarget.type === "plugin" ? "plugins" : "themes"}`;
      const res = await fetch(url, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: deleteTarget.slug }) });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success(`${deleteTarget.name} silindi`);
      setDeleteTarget(null);
      if (deleteTarget.type === "plugin") fetchPlugins(); else fetchThemes();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Silme başarısız"); }
    finally { setActionLoading(null); }
  }

  async function themeAction(slug: string, action: "activate" | "update") {
    setActionLoading(`theme-${action}-${slug}`);
    try {
      const res = await fetch(`/api/sites/${id}/themes`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, action }) });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success(action === "activate" ? "Tema aktif edildi" : "Tema güncellendi");
      fetchThemes();
      if (action === "update" && updates) fetchUpdates();
    } catch (e) { toast.error(e instanceof Error ? e.message : "İşlem başarısız"); }
    finally { setActionLoading(null); }
  }

  async function applyUpdate(type: string, slug?: string) {
    const key = slug ? `update-${type}-${slug}` : `update-${type}`;
    setActionLoading(key);
    try {
      const res = await fetch(`/api/sites/${id}/updates`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, slug }) });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Güncelleme tamamlandı");
      fetchUpdates();
      if (type === "plugin" || type === "all-plugins") fetchPlugins();
      if (type === "theme" || type === "all-themes") fetchThemes();
      if (type === "core") fetchInfo();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Güncelleme başarısız"); }
    finally { setActionLoading(null); }
  }

  async function toolAction(action: string, extra?: Record<string, string>) {
    setActionLoading(`tool-${action}`);
    try {
      const res = await fetch(`/api/sites/${id}/maintenance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("İşlem tamamlandı");
      fetchMaintenance();
    } catch (e) { toast.error(e instanceof Error ? e.message : "İşlem başarısız"); }
    finally { setActionLoading(null); }
  }

  async function resetPassword() {
    if (!resetForm.username || !resetForm.password) return;
    setActionLoading("tool-reset-password");
    try {
      const res = await fetch(`/api/sites/${id}/maintenance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reset-password", ...resetForm }) });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Şifre güncellendi");
      setResetPassOpen(false); setResetForm({ username: "", password: "" });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Şifre güncellenemedi"); }
    finally { setActionLoading(null); }
  }

  async function openResetPassDialog() {
    setResetForm({ username: "", password: "" }); setShowPass(false); setResetPassOpen(true); setLoadingUsers(true);
    try {
      const res = await fetch(`/api/sites/${id}/users`);
      if (!res.ok) throw new Error((await res.json()).error);
      const users: WpUser[] = await res.json();
      setWpUsers(users);
      if (users.length > 0) setResetForm((f) => ({ ...f, username: users[0].user_login }));
    } catch (e) { toast.error(e instanceof Error ? e.message : "Kullanıcılar yüklenemedi"); }
    finally { setLoadingUsers(false); }
  }

  async function handleCacheAction(action: "enable" | "clear" | "disable") {
    setCacheAction(action); setCacheLogs([]);
    try {
      const res = await fetch(`/api/sites/${id}/cache`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.logs) setCacheLogs(data.logs);
      toast.success(action === "enable" ? "Önbellekleme sistemi kuruldu" : action === "clear" ? "Önbellek temizlendi" : "Önbellek devre dışı bırakıldı");
      fetchCacheStatus();
    } catch (e) { toast.error(e instanceof Error ? e.message : "İşlem başarısız"); }
    finally { setCacheAction(null); }
  }

  const totalUpdates = (updates?.core.length ?? 0) + (updates?.plugins.length ?? 0) + (updates?.themes.length ?? 0);
  const filteredPlugins = plugins.filter((p) =>
    !pluginSearch || (p.title || p.name).toLowerCase().includes(pluginSearch.toLowerCase())
  );

  /* ── Shared card style ── */
  const cardCls = "bg-card border border-border rounded-lg";
  const btnOutline = "border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 h-8 text-xs";

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link href="/dashboard/sites">
          <Button variant="ghost" size="icon" className="h-8 w-8 text-zinc-500 hover:text-white hover:bg-white/5">
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </Link>
        <div className="flex-1">
          {loadingInfo ? (
            <div className="h-6 w-48 animate-pulse bg-white/5 rounded" />
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-tight font-[family-name:var(--font-heading)]">{info?.name ?? info?.domain}</h1>
              <div className="flex items-center gap-2 mt-0.5">
                <a href={`https://${info?.domain}`} target="_blank" rel="noopener noreferrer"
                  className="text-xs text-zinc-500 hover:text-zinc-300 flex items-center gap-1 font-mono transition-colors">
                  {info?.domain} <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </>
          )}
        </div>
        {info && (
          <div className="flex items-center gap-2">
            {info.wpVersion && <span className="text-[10px] font-medium px-2 py-0.5 rounded border text-zinc-400 bg-white/5 border-white/10">WP {info.wpVersion}</span>}
            {info.phpVersion && <span className="font-mono text-[10px] font-medium px-2 py-0.5 rounded border text-zinc-400 bg-white/5 border-white/10">PHP {info.phpVersion}</span>}
          </div>
        )}
      </div>

      {/* Stats */}
      {info && !loadingInfo && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Kullanıcılar", value: info.userCount },
            { label: "Eklentiler",   value: info.pluginCount },
            { label: "Durum",        value: info.status, isText: true },
            { label: "Bekleyen Günc.", value: updates !== null ? (
              <span className={totalUpdates > 0 ? "text-amber-400" : "text-emerald-400"}>{totalUpdates}</span>
            ) : "—", isEl: true },
          ].map(({ label, value, isText, isEl }) => (
            <div key={label} className={`${cardCls} p-4`}>
              <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1">{label}</p>
              <p className={`text-xl font-bold ${isText ? "text-sm font-medium mt-1 capitalize text-zinc-300" : "text-white"}`}>
                {isEl ? value as React.ReactNode : String(value)}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Site Yönetimi: Faz 27 — 9 düz sekme yerine kategorilere ayrılmış
          kenar çubuğu navigasyonu (design_agent blueprint'i, design_guidelines.json).
          Radix/base-ui Tabs `orientation="vertical"` ile hazır destekliyor:
          TabsList otomatik olarak dikey, tam genişlikte, sol hizalı render ediliyor. */}
      <Tabs value={activeTab} onValueChange={handleTabChange} orientation="vertical" className="flex-col sm:flex-row items-start gap-6">
        <TabsList className="w-full sm:w-52 shrink-0 h-fit flex-col items-stretch bg-transparent p-0 gap-0.5" data-testid="site-nav-sidebar">
          <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">WordPress</p>
          <TabsTrigger value="plugins" data-testid="tab-plugins" className="justify-start gap-2">
            <Puzzle className="h-3.5 w-3.5" strokeWidth={1.5} /> Eklentiler
          </TabsTrigger>
          <TabsTrigger value="themes" data-testid="tab-themes" className="justify-start gap-2">
            <Palette className="h-3.5 w-3.5" strokeWidth={1.5} /> Temalar
          </TabsTrigger>
          <TabsTrigger value="updates" data-testid="tab-updates" className="justify-start gap-2">
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} /> Güncellemeler
            {totalUpdates > 0 && <span className="ml-auto bg-amber-500 text-black rounded-full px-1.5 text-[10px] font-bold">{totalUpdates}</span>}
          </TabsTrigger>

          <p className="px-2.5 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">Performans</p>
          <TabsTrigger value="cache" data-testid="tab-cache" className="justify-start gap-2">
            <Zap className="h-3.5 w-3.5" strokeWidth={1.5} /> Önbellek
          </TabsTrigger>

          <p className="px-2.5 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">Altyapı</p>
          <TabsTrigger value="files" data-testid="tab-files" className="justify-start gap-2">
            <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.5} /> Dosyalar
          </TabsTrigger>
          <TabsTrigger value="database" data-testid="tab-database" className="justify-start gap-2">
            <Database className="h-3.5 w-3.5" strokeWidth={1.5} /> Veritabanı
          </TabsTrigger>
          <TabsTrigger value="ssl" data-testid="tab-ssl" className="justify-start gap-2">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} /> SSL
          </TabsTrigger>
          <TabsTrigger value="domain" data-testid="tab-domain" className="justify-start gap-2">
            <Globe className="h-3.5 w-3.5" strokeWidth={1.5} /> Domain
          </TabsTrigger>

          <p className="px-2.5 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">Gelişmiş</p>
          <TabsTrigger value="debug-log" data-testid="tab-debug-log" className="justify-start gap-2">
            <FileText className="h-3.5 w-3.5" strokeWidth={1.5} /> Debug Log
          </TabsTrigger>
          <TabsTrigger value="tools" data-testid="tab-tools" className="justify-start gap-2">
            <Wrench className="h-3.5 w-3.5" strokeWidth={1.5} /> Araçlar
          </TabsTrigger>
        </TabsList>

        <div className="flex-1 min-w-0 w-full">
        {/* ── Plugins ── */}
        <TabsContent value="plugins" className="mt-5 space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" strokeWidth={1.5} />
              <Input
                value={pluginSearch}
                onChange={(e) => setPluginSearch(e.target.value)}
                placeholder="Eklenti ara..."
                className="pl-8 h-8 text-xs bg-white/5 border-white/10"
                data-testid="plugin-search-input"
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={fetchPlugins} disabled={loadingPlugins} className={btnOutline}>
                <RefreshCw className={`h-3 w-3 mr-1.5 ${loadingPlugins ? "animate-spin" : ""}`} strokeWidth={1.5} /> Yenile
              </Button>
              <Button size="sm" onClick={() => setInstallPluginOpen(true)} className="h-8 text-xs bg-primary hover:bg-primary/90 text-white" data-testid="install-plugin-btn">
                <Download className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Eklenti Yükle
              </Button>
            </div>
          </div>
          <p className="text-xs text-zinc-500">
            {plugins.length > 0 && (pluginSearch ? `${filteredPlugins.length} / ${plugins.length} eklenti` : `${plugins.length} eklenti`)}
          </p>

          {loadingPlugins ? (
            <div className="space-y-2">{[...Array(4)].map((_, i) => <div key={i} className="h-12 animate-pulse bg-card rounded-lg" />)}</div>
          ) : plugins.length === 0 ? (
            <div className={`${cardCls} flex flex-col items-center justify-center py-12 text-zinc-600`}><Puzzle className="h-8 w-8 mb-2 opacity-20" strokeWidth={1} /><p className="text-sm">Eklenti bulunamadı</p></div>
          ) : filteredPlugins.length === 0 ? (
            <div className={`${cardCls} flex flex-col items-center justify-center py-12 text-zinc-600`}><Search className="h-8 w-8 mb-2 opacity-20" strokeWidth={1} /><p className="text-sm">&quot;{pluginSearch}&quot; ile eşleşen eklenti yok</p></div>
          ) : (
            <div className={`${cardCls} overflow-hidden`}>
              {filteredPlugins.map((p, i) => (
                <div key={p.name} className={`flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors ${i > 0 ? "border-t border-white/5" : ""}`}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-white">{p.title || p.name}</span>
                      <PluginBadge status={p.status} />
                      {p.update === "available" && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded border text-amber-400 bg-amber-500/10 border-amber-500/20">
                          → {p.update_version}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-zinc-600 mt-0.5">v{p.version} · {p.name}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {p.update === "available" && (
                      <IconActionButton icon={RefreshCw} label="Eklentiyi Güncelle" className="h-7 w-7" disabled={!!actionLoading} loading={actionLoading === `plugin-update-${p.name}`} onClick={() => pluginAction(p.name, "update")} />
                    )}
                    {p.status === "inactive" ? (
                      <IconActionButton icon={Power} label="Etkinleştir" tone="info" className="h-7 w-7" disabled={!!actionLoading} loading={actionLoading === `plugin-activate-${p.name}`} onClick={() => pluginAction(p.name, "activate")} />
                    ) : p.status === "active" ? (
                      <IconActionButton icon={PowerOff} label="Devre Dışı Bırak" className="h-7 w-7" disabled={!!actionLoading} loading={actionLoading === `plugin-deactivate-${p.name}`} onClick={() => pluginAction(p.name, "deactivate")} />
                    ) : null}
                    <div className="pl-1 ml-0.5 border-l border-white/10">
                      <IconActionButton icon={Trash2} label="Eklentiyi Sil" tone="danger" className="h-7 w-7" disabled={!!actionLoading} onClick={() => setDeleteTarget({ type: "plugin", slug: p.name, name: p.title || p.name })} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* ── Themes ── */}
        <TabsContent value="themes" className="mt-5 space-y-3">
          <div className="flex justify-between items-center">
            <p className="text-xs text-zinc-500">{themes.length > 0 ? `${themes.length} tema` : ""}</p>
            <Button variant="outline" size="sm" onClick={fetchThemes} disabled={loadingThemes} className={btnOutline}>
              <RefreshCw className={`h-3 w-3 mr-1.5 ${loadingThemes ? "animate-spin" : ""}`} strokeWidth={1.5} /> Yenile
            </Button>
          </div>
          {loadingThemes ? (
            <div className="grid sm:grid-cols-2 gap-3">{[...Array(3)].map((_, i) => <div key={i} className="h-20 animate-pulse bg-card rounded-lg" />)}</div>
          ) : themes.length === 0 ? (
            <div className={`${cardCls} flex flex-col items-center justify-center py-12 text-zinc-600`}><Palette className="h-8 w-8 mb-2 opacity-20" strokeWidth={1} /><p className="text-sm">Tema bulunamadı</p></div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {themes.map((t) => (
                <div key={t.name} className={`${cardCls} p-4 ${t.status === "active" ? "border-emerald-500/20" : ""}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-white">{t.title || t.name}</span>
                        {t.status === "active" && <span className="text-[10px] font-medium px-2 py-0.5 rounded border text-emerald-400 bg-emerald-500/10 border-emerald-500/20">Aktif</span>}
                        {t.update === "available" && <span className="text-[10px] font-medium px-2 py-0.5 rounded border text-amber-400 bg-amber-500/10 border-amber-500/20">→ {t.update_version}</span>}
                      </div>
                      <p className="font-mono text-[11px] text-zinc-600 mt-0.5">v{t.version}</p>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {t.update === "available" && (
                        <IconActionButton icon={RefreshCw} label="Temayı Güncelle" className="h-7 w-7" disabled={!!actionLoading} loading={actionLoading === `theme-update-${t.name}`} onClick={() => themeAction(t.name, "update")} />
                      )}
                      {t.status !== "active" && (
                        <>
                          <IconActionButton icon={CheckCircle} label="Temayı Etkinleştir" tone="info" className="h-7 w-7" disabled={!!actionLoading} loading={actionLoading === `theme-activate-${t.name}`} onClick={() => themeAction(t.name, "activate")} />
                          <div className="pl-1 ml-0.5 border-l border-white/10">
                            <IconActionButton icon={Trash2} label="Temayı Sil" tone="danger" className="h-7 w-7" disabled={!!actionLoading} onClick={() => setDeleteTarget({ type: "theme", slug: t.name, name: t.title || t.name })} />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* ── Updates ── */}
        <TabsContent value="updates" className="mt-5 space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-zinc-500">{updates ? `${totalUpdates} bekleyen güncelleme` : ""}</p>
            <Button variant="outline" size="sm" onClick={fetchUpdates} disabled={loadingUpdates} className={btnOutline}>
              <RefreshCw className={`h-3 w-3 mr-1.5 ${loadingUpdates ? "animate-spin" : ""}`} strokeWidth={1.5} /> Kontrol Et
            </Button>
          </div>
          {loadingUpdates ? (
            <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-12 animate-pulse bg-card rounded-lg" />)}</div>
          ) : !updates ? null : totalUpdates === 0 ? (
            <div className={`${cardCls} flex flex-col items-center justify-center py-12 text-emerald-400`}>
              <CheckCircle className="h-8 w-8 mb-2" strokeWidth={1.5} />
              <p className="font-medium text-sm">Her şey güncel!</p>
            </div>
          ) : (
            <div className="space-y-4">
              {updates.core.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">WordPress Core</p>
                  {updates.core.map((u) => (
                    <div key={u.version} className={`${cardCls} flex items-center justify-between px-4 py-3`}>
                      <div><span className="text-sm font-medium text-white">WordPress</span><p className="font-mono text-xs text-zinc-600">→ v{u.version}</p></div>
                      <Button size="sm" onClick={() => applyUpdate("core")} disabled={!!actionLoading} className="h-8 text-xs bg-primary hover:bg-primary/90 text-white">
                        {actionLoading === "update-core" ? <Loader2 className="h-3 w-3 animate-spin mr-1.5" /> : <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} />}Güncelle
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {updates.plugins.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Eklentiler ({updates.plugins.length})</p>
                    <Button variant="outline" size="sm" onClick={() => applyUpdate("all-plugins")} disabled={!!actionLoading} className={btnOutline}>
                      {actionLoading === "update-all-plugins" && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Tümünü Güncelle
                    </Button>
                  </div>
                  <div className={`${cardCls} overflow-hidden`}>
                    {updates.plugins.map((p, i) => (
                      <div key={p.name} className={`flex items-center justify-between px-4 py-3 ${i > 0 ? "border-t border-white/5" : ""}`}>
                        <div><span className="text-sm font-medium text-white">{p.title || p.name}</span><p className="font-mono text-xs text-zinc-600">v{p.version} → v{p.update_version}</p></div>
                        <Button variant="outline" size="sm" onClick={() => applyUpdate("plugin", p.name)} disabled={!!actionLoading} className="h-7 w-7 p-0 border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">
                          {actionLoading === `update-plugin-${p.name}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" strokeWidth={1.5} />}
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {updates.themes.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Temalar ({updates.themes.length})</p>
                    <Button variant="outline" size="sm" onClick={() => applyUpdate("all-themes")} disabled={!!actionLoading} className={btnOutline}>
                      {actionLoading === "update-all-themes" && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Tümünü Güncelle
                    </Button>
                  </div>
                  <div className={`${cardCls} overflow-hidden`}>
                    {updates.themes.map((t, i) => (
                      <div key={t.name} className={`flex items-center justify-between px-4 py-3 ${i > 0 ? "border-t border-white/5" : ""}`}>
                        <div><span className="text-sm font-medium text-white">{t.title || t.name}</span><p className="font-mono text-xs text-zinc-600">v{t.version} → v{t.update_version}</p></div>
                        <Button variant="outline" size="sm" onClick={() => applyUpdate("theme", t.name)} disabled={!!actionLoading} className="h-7 w-7 p-0 border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">
                          {actionLoading === `update-theme-${t.name}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" strokeWidth={1.5} />}
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </TabsContent>

        {/* ── Cache ── */}
        <TabsContent value="cache" className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { label: "Sayfa Önbelleği", sub: "LiteSpeed Cache", active: cacheStatus?.pageCacheActive, activeColor: "text-emerald-400 border-emerald-500/20 bg-emerald-500/5", icon: cacheStatus?.pageCacheActive ? CheckCircle : ServerCrash, iconColor: cacheStatus?.pageCacheActive ? "text-emerald-400" : "text-zinc-600", statusText: cacheStatus?.pageCacheActive ? "Aktif" : "Pasif" },
              { label: "Nesne Önbelleği", sub: "Redis Object Cache", active: cacheStatus?.objectCacheActive, activeColor: "text-blue-400 border-blue-500/20 bg-blue-500/5", icon: cacheStatus?.objectCacheActive ? CheckCircle : Database, iconColor: cacheStatus?.objectCacheActive ? "text-blue-400" : "text-zinc-600", statusText: cacheStatus?.objectCacheActive ? "Aktif" : "Pasif" },
              { label: "Redis Bağlantısı", sub: "Bağlantı durumu", active: cacheStatus?.redisConnected, activeColor: "text-violet-400 border-violet-500/20 bg-violet-500/5", icon: cacheStatus?.redisConnected ? Wifi : WifiOff, iconColor: cacheStatus?.redisConnected ? "text-violet-400" : "text-red-400", statusText: cacheStatus?.redisConnected ? "Bağlı" : "Bağlı değil" },
            ].map(({ label, sub, active, activeColor, icon: Icon, iconColor, statusText }) => (
              <div key={label} className={`${cardCls} p-4 ${active ? activeColor : ""}`}>
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-[10px] text-zinc-500 uppercase tracking-wider">{label}</p>
                    <p className="text-xs font-medium text-white mt-0.5">{sub}</p>
                  </div>
                  {loadingCache ? <Loader2 className="h-4 w-4 animate-spin text-zinc-600" /> : <Icon className={`h-4 w-4 ${iconColor}`} strokeWidth={1.5} />}
                </div>
                <p className={`text-xs font-medium ${active ? iconColor : "text-zinc-600"}`}>
                  {loadingCache ? "Kontrol ediliyor..." : statusText}
                </p>
              </div>
            ))}
          </div>

          <div className={cardCls}>
            <div className="px-4 pt-4 pb-3 border-b border-white/5">
              <p className="text-sm font-semibold flex items-center gap-2"><Zap className="h-3.5 w-3.5 text-amber-400" strokeWidth={1.5} />Önbellek İşlemleri</p>
            </div>
            <div className="p-4 space-y-3">
              {!cacheStatus?.redisConfigured && (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3" data-testid="friendly-error-state">
                  <div className="flex items-start gap-2 text-xs text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <p>Nesne önbelleği (Redis) bu sunucu için yapılandırılmamış — sistem yöneticinizin bu ayarı tamamlaması gerekiyor.</p>
                  </div>
                  <Collapsible>
                    <CollapsibleTrigger
                      render={<button type="button" className="mt-1.5 pl-5 text-[11px] text-amber-400/70 hover:text-amber-300 flex items-center gap-1" data-testid="cache-tech-detail-trigger" />}
                    >
                      <FileText className="h-2.5 w-2.5" strokeWidth={1.5} /> Teknik Detay
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <p className="pl-5 mt-1 font-mono text-[11px] text-amber-400/60">SHARED_REDIS_HOST env var tanımlı değil.</p>
                    </CollapsibleContent>
                  </Collapsible>
                </div>
              )}
              {cacheStatus?.redisConfigured && !cacheStatus?.redisConnected && cacheStatus?.objectCacheActive && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-300">
                  <WifiOff className="h-3.5 w-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <p>Redis&apos;e erişilemiyor. Network ayarlarını kontrol edin.</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => handleCacheAction("enable")} disabled={!!cacheAction || !cacheStatus?.redisConfigured} className="gap-2 h-8 text-xs bg-primary hover:bg-primary/90 text-white" data-testid="cache-enable-btn">
                  {cacheAction === "enable" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" strokeWidth={1.5} />}
                  {cacheStatus?.pageCacheActive && cacheStatus?.objectCacheActive ? "Yeniden Kur" : "Etkinleştir"}
                </Button>
                <Button variant="outline" onClick={() => handleCacheAction("clear")} disabled={!!cacheAction} className={`gap-2 ${btnOutline}`} data-testid="cache-clear-btn">
                  {cacheAction === "clear" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />}
                  Temizle
                </Button>
                {(cacheStatus?.pageCacheActive || cacheStatus?.objectCacheActive) && (
                  <Button variant="ghost" onClick={() => handleCacheAction("disable")} disabled={!!cacheAction} className="gap-2 h-8 text-xs text-zinc-500 hover:text-red-400 hover:bg-red-500/10" data-testid="cache-disable-btn">
                    {cacheAction === "disable" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PowerOff className="h-3.5 w-3.5" strokeWidth={1.5} />}
                    Devre Dışı
                  </Button>
                )}
                <Button variant="ghost" onClick={fetchCacheStatus} disabled={loadingCache} className="gap-2 h-8 text-xs text-zinc-500 hover:text-white hover:bg-white/5">
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingCache ? "animate-spin" : ""}`} strokeWidth={1.5} /> Yenile
                </Button>
              </div>
              {cacheLogs.length > 0 && (
                <div className="rounded-lg border border-border bg-black/40 p-3 mt-1">
                  <p className="text-[10px] font-medium text-zinc-500 flex items-center gap-1.5 mb-2">
                    <FileText className="h-3 w-3" strokeWidth={1.5} /> İşlem Logu
                  </p>
                  {cacheLogs.map((log, i) => (
                    <p key={i} className="font-mono text-[11px] text-zinc-400"><span className="text-zinc-600 mr-2">›</span>{log}</p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── Files ── */}
        <TabsContent value="files" className="mt-5">
          <FileManager siteId={id} />
        </TabsContent>

        {/* ── Database ── */}
        <TabsContent value="database" className="mt-5 space-y-4">
          {loadingDb ? (
            <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-12 animate-pulse bg-card rounded-lg" />)}</div>
          ) : !dbInfo ? null : (
            <>
              <div className={cardCls}>
                <div className="px-4 pt-4 pb-3 border-b border-white/5">
                  <p className="text-sm font-semibold flex items-center gap-2">
                    <Database className="h-3.5 w-3.5 text-blue-400" strokeWidth={1.5} /> Veritabanı Bilgileri
                  </p>
                </div>
                <div className="divide-y divide-white/5">
                  {[
                    { label: "Veritabanı Adı", value: dbInfo.dbName, testid: "db-name" },
                    { label: "Kullanıcı", value: dbInfo.dbUser ?? "—", testid: "db-user" },
                    { label: "Host", value: dbInfo.dbHost, testid: "db-host" },
                  ].map(({ label, value, testid }) => (
                    <div key={label} className="flex items-center justify-between px-4 py-3">
                      <span className="text-xs text-zinc-500 uppercase tracking-wider">{label}</span>
                      <span className="font-mono text-sm text-zinc-300" data-testid={testid}>{value}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-xs text-zinc-500 uppercase tracking-wider">Şifre</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm text-zinc-300" data-testid="db-password">
                        {dbInfo.dbPassword ? (showDbPass ? dbInfo.dbPassword : "●●●●●●●●●●") : "—"}
                      </span>
                      {dbInfo.dbPassword && (
                        <button onClick={() => setShowDbPass((v) => !v)} className="text-zinc-500 hover:text-zinc-300 transition-colors" data-testid="db-password-toggle">
                          {showDbPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className={cardCls}>
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-white">phpMyAdmin</p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {dbInfo.pmaUrl
                        ? "Yukarıdaki kullanıcı ve şifre ile giriş yapıp bu veritabanını yönetebilirsiniz."
                        : "phpMyAdmin domaini henüz atanmadı — Ayarlar > Paylaşımlı Hosting'den atayın."}
                    </p>
                  </div>
                  {dbInfo.pmaUrl ? (
                    <Button
                      size="sm"
                      onClick={() => window.open(dbInfo.pmaUrl!, "_blank")}
                      className="h-8 text-xs bg-primary hover:bg-primary/90 text-white shrink-0"
                      data-testid="open-pma-btn"
                    >
                      <ExternalLink className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> phpMyAdmin&apos;i Aç
                    </Button>
                  ) : (
                    <Link href="/dashboard/settings">
                      <Button variant="outline" size="sm" className={`${btnOutline} shrink-0`} data-testid="pma-settings-link">
                        Ayarlara Git
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            </>
          )}
        </TabsContent>

        {/* ── SSL ── */}
        <TabsContent value="ssl" className="mt-5">
          <SslTab siteId={id} />
        </TabsContent>

        {/* ── Domain (kalan süre + nameserver, DomScan API + domain değiştirme) ── */}
        <TabsContent value="domain" className="mt-5 space-y-4">
          <DomainTab siteId={id} />
          {/* Domain Değiştir — Faz 27'de buraya taşındı (önceden "Araçlar"da
              alakasız araçların arasında kayboluyordu; artık domain'e dair
              her şey burada tek yerde) */}
          <div className={cardCls}>
            <div className="px-4 pt-4 pb-4">
              <div className="flex items-center gap-2 mb-1">
                <Globe className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                <p className="text-sm font-semibold text-white">Domain Değiştir</p>
              </div>
              <p className="text-xs text-zinc-500 mb-3">Siteyi yeni bir domaine taşır: dosyalar, vhost, SSL ve DB&apos;deki tüm URL&apos;ler güncellenir.</p>
              {info && <ChangeDomainDialog siteId={id} currentDomain={info.domain} onChanged={() => { fetchInfo(); setDbInfo(null); }} />}
            </div>
          </div>
        </TabsContent>


        {/* ── Debug Log ── */}
        <TabsContent value="debug-log" className="mt-5">
          <DebugLogTab siteId={id} />
        </TabsContent>

        {/* ── Tools ── */}
        <TabsContent value="tools" className="mt-5">
          {loadingMaintenance ? (
            <div className="grid sm:grid-cols-2 gap-3">{[...Array(4)].map((_, i) => <div key={i} className="h-24 animate-pulse bg-card rounded-lg" />)}</div>
          ) : (
            <div className="space-y-5">
              {/* Site Durumu */}
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">Site Durumu</p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {/* Bakım Modu */}
                  <div className={cardCls}>
                    <div className="px-4 pt-4 pb-2">
                      <div className="flex items-center gap-2 mb-1">
                        <Wrench className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-white">Bakım Modu</p>
                      </div>
                      <p className="text-xs text-zinc-500 mb-3">Ziyaretçilere bakım sayfası gösterir.</p>
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${maintenance?.maintenanceActive ? "text-amber-400 bg-amber-500/10 border-amber-500/20" : "text-zinc-400 bg-white/5 border-white/10"}`}>
                          {maintenance?.maintenanceActive ? "Aktif" : "Pasif"}
                        </span>
                        <Button variant="outline" size="sm" disabled={!!actionLoading} onClick={() => toolAction(maintenance?.maintenanceActive ? "maintenance-off" : "maintenance-on")} className={`h-7 text-xs ${btnOutline}`}>
                          {(actionLoading === "tool-maintenance-on" || actionLoading === "tool-maintenance-off") && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
                          {maintenance?.maintenanceActive ? "Kapat" : "Aç"}
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Arama Motoru */}
                  <div className={cardCls}>
                    <div className="px-4 pt-4 pb-2">
                      <div className="flex items-center gap-2 mb-1">
                        <Search className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-white">Arama Motoru</p>
                      </div>
                      <p className="text-xs text-zinc-500 mb-3">Kapalıyken indekslemez.</p>
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${maintenance?.searchIndexEnabled ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" : "text-zinc-400 bg-white/5 border-white/10"}`}>
                          {maintenance?.searchIndexEnabled ? "Açık" : "Kapalı"}
                        </span>
                        <Button variant="outline" size="sm" disabled={!!actionLoading} onClick={() => toolAction(maintenance?.searchIndexEnabled ? "search-index-off" : "search-index-on")} className={`h-7 text-xs ${btnOutline}`}>
                          {(actionLoading === "tool-search-index-on" || actionLoading === "tool-search-index-off") && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
                          {maintenance?.searchIndexEnabled ? "Kapat" : "Aç"}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Güvenlik & Erişim */}
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">Güvenlik &amp; Erişim</p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {/* Şifre Sıfırla */}
                  <div className={cardCls}>
                    <div className="px-4 pt-4 pb-4">
                      <div className="flex items-center gap-2 mb-1">
                        <Key className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-white">Admin Şifresi</p>
                      </div>
                      <p className="text-xs text-zinc-500 mb-3">Kullanıcı şifresini değiştirir.</p>
                      <Button variant="outline" size="sm" onClick={openResetPassDialog} className={`h-7 text-xs ${btnOutline}`}>
                        <Key className="h-3 w-3 mr-1.5" strokeWidth={1.5} />Şifre Değiştir
                      </Button>
                    </div>
                  </div>

                  {/* İzinleri Düzelt */}
                  <div className={cardCls}>
                    <div className="px-4 pt-4 pb-4">
                      <div className="flex items-center gap-2 mb-1">
                        <Wrench className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-white">Dosya İzinleri</p>
                      </div>
                      <p className="text-xs text-zinc-500 mb-3">Sahiplik ve izinleri düzeltir (www-data, 755/644).</p>
                      <Button variant="outline" size="sm" disabled={!!actionLoading} onClick={() => toolAction("fix-permissions")} className={`h-7 text-xs ${btnOutline}`}>
                        {actionLoading === "tool-fix-permissions" ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Wrench className="h-3 w-3 mr-1.5" strokeWidth={1.5} />}İzinleri Düzelt
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Sunucu */}
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">Sunucu</p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {/* Cache Temizle */}
                  <div className={cardCls}>
                    <div className="px-4 pt-4 pb-4">
                      <div className="flex items-center gap-2 mb-1">
                        <RefreshCw className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-white">Önbelleği Temizle</p>
                      </div>
                      <p className="text-xs text-zinc-500 mb-3">WordPress object cache&apos;i temizler.</p>
                      <Button variant="outline" size="sm" disabled={!!actionLoading} onClick={() => toolAction("flush-cache")} className={`h-7 text-xs ${btnOutline}`}>
                        {actionLoading === "tool-flush-cache" && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Temizle
                      </Button>
                    </div>
                  </div>

                  {/* Memory Fix */}
                  <div className={cardCls}>
                    <div className="px-4 pt-4 pb-4">
                      <div className="flex items-center gap-2 mb-1">
                        <Puzzle className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-white">PHP Memory Limit</p>
                      </div>
                      <p className="text-xs text-zinc-500 mb-3">wp-config.php&apos;ye WP_MEMORY_LIMIT=512M ekler (ağır temalar için).</p>
                      <Button variant="outline" size="sm" disabled={!!actionLoading} onClick={() => toolAction("fix-memory")} className={`h-7 text-xs ${btnOutline}`}>
                        {actionLoading === "tool-fix-memory" ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Puzzle className="h-3 w-3 mr-1.5" strokeWidth={1.5} />}512MB&apos;ye Çıkar
                      </Button>
                    </div>
                  </div>

                  {/* Permalink Onar */}
                  <div className={cardCls}>
                    <div className="px-4 pt-4 pb-4">
                      <div className="flex items-center gap-2 mb-1">
                        <Globe className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
                        <p className="text-sm font-semibold text-white">Permalink Onar</p>
                      </div>
                      <p className="text-xs text-zinc-500 mb-3">
                        İçerik sayfaları 404 veriyorsa: permalink yapısını ayarlar,
                        .htaccess kurallarını yeniden yazar ve OLS&apos;yi yeniden başlatır.
                      </p>
                      <Button
                        variant="outline" size="sm"
                        disabled={!!actionLoading}
                        onClick={async () => {
                          setActionLoading("tool-repair-permalinks");
                          try {
                            const res = await fetch(`/api/sites/${id}/repair-permalinks`, { method: "POST" });
                            if (!res.ok) throw new Error((await res.json()).error);
                            toast.success("Permalink kuralları yenilendi, OLS yeniden başlatıldı");
                          } catch (e) { toast.error(e instanceof Error ? e.message : "İşlem başarısız"); }
                          finally { setActionLoading(null); }
                        }}
                        className={`h-7 text-xs ${btnOutline}`}
                        data-testid="repair-permalinks-btn"
                      >
                        {actionLoading === "tool-repair-permalinks"
                          ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                          : <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} />}
                        Permalink Onar
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </TabsContent>
        </div>
      </Tabs>

      {/* ── Install Plugin Dialog ── */}
      <Dialog open={installPluginOpen} onOpenChange={setInstallPluginOpen}>
        <DialogContent className="bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Eklenti Yükle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div>
              <Label className="text-xs text-zinc-400 uppercase tracking-wider">WordPress.org Eklenti Slug</Label>
              <Input placeholder="örn: woocommerce" value={installSlug} onChange={(e) => setInstallSlug(e.target.value)} onKeyDown={(e) => e.key === "Enter" && installPlugin()} className="bg-white/5 border-white/10 mt-1.5" />
              <p className="text-[11px] text-zinc-600 mt-1">wordpress.org/plugins/<strong>eklenti-adi</strong></p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setInstallPluginOpen(false)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">İptal</Button>
              <Button onClick={installPlugin} disabled={!installSlug.trim() || actionLoading === "install-plugin"} className="bg-primary hover:bg-primary/90 text-white" data-testid="confirm-install-plugin-btn">
                {actionLoading === "install-plugin" && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}Yükle ve Aktif Et
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Reset Password Dialog ── */}
      <Dialog open={resetPassOpen} onOpenChange={(o) => { setResetPassOpen(o); if (!o) setWpUsers([]); }}>
        <DialogContent className="bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Şifre Değiştir</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div>
              <Label className="text-xs text-zinc-400 uppercase tracking-wider">Kullanıcı</Label>
              {loadingUsers ? (
                <div className="flex items-center gap-2 h-10 px-3 border border-white/10 rounded-md text-sm text-zinc-500 bg-white/5 mt-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />Yükleniyor...
                </div>
              ) : wpUsers.length > 0 ? (
                <Select value={resetForm.username} onValueChange={(val) => setResetForm((f) => ({ ...f, username: val ?? "" }))}>
                  <SelectTrigger data-testid="user-select-trigger" className="bg-white/5 border-white/10 mt-1.5">
                    <SelectValue placeholder="Kullanıcı seçin" />
                  </SelectTrigger>
                  <SelectContent className="bg-accent border-white/10">
                    {wpUsers.map((u) => (
                      <SelectItem key={u.ID} value={u.user_login}>
                        <span className="font-medium">{u.user_login}</span>
                        {u.display_name && u.display_name !== u.user_login && <span className="text-zinc-500 ml-1.5">— {u.display_name}</span>}
                        {u.roles && <span className="font-mono text-xs text-zinc-600 ml-1.5">({u.roles})</span>}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input data-testid="username-input-fallback" placeholder="Kullanıcı adını girin" value={resetForm.username} onChange={(e) => setResetForm((f) => ({ ...f, username: e.target.value }))} className="bg-white/5 border-white/10 mt-1.5" />
              )}
            </div>
            <div>
              <Label className="text-xs text-zinc-400 uppercase tracking-wider">Yeni Şifre</Label>
              <div className="relative mt-1.5">
                <Input data-testid="new-password-input" type={showPass ? "text" : "password"} value={resetForm.password} onChange={(e) => setResetForm((f) => ({ ...f, password: e.target.value }))} className="bg-white/5 border-white/10 pr-10" placeholder="Yeni şifre girin" />
                <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300" onClick={() => setShowPass((v) => !v)}>
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setResetPassOpen(false)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">İptal</Button>
              <Button onClick={resetPassword} disabled={!resetForm.username || !resetForm.password || actionLoading === "tool-reset-password"} className="bg-primary hover:bg-primary/90 text-white" data-testid="confirm-reset-password-btn">
                {actionLoading === "tool-reset-password" && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}Güncelle
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirm Dialog ── */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent className="bg-card border-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-[family-name:var(--font-heading)]">{deleteTarget?.name} silinecek</AlertDialogTitle>
            <AlertDialogDescription className="text-zinc-500">
              Bu {deleteTarget?.type === "plugin" ? "eklenti" : "tema"} kalıcı olarak silinecek. Bu işlem geri alınamaz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 bg-transparent">İptal</AlertDialogCancel>
            <AlertDialogAction onClick={deleteItem} disabled={!!actionLoading} className="bg-red-600 hover:bg-red-700 text-white" data-testid="confirm-delete-btn">
              {actionLoading && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Site domaininin canlı SSL sertifika bilgisi (tls.getPeerCertificate) */
function SslTab({ siteId }: { siteId: string }) {
  const [data, setData] = useState<{
    ok: boolean; domain: string; issuer: string | null; subject: string | null;
    validFrom: string | null; validTo: string | null; daysRemaining: number | null;
    fingerprint: string | null; altNames: string[]; error?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/ssl`);
      setData(await res.json());
    } catch (e) {
      setData({ ok: false, domain: "", issuer: null, subject: null, validFrom: null, validTo: null,
        daysRemaining: null, fingerprint: null, altNames: [], error: e instanceof Error ? e.message : "Hata" });
    } finally {
      setLoading(false);
    }
  }, [siteId]);

  useEffect(() => { queueMicrotask(load); }, [load]);

  // DNS sonradan eklenen sitelerde Let's Encrypt ilk denemede DNS henüz
  // yayılmadığı için başarısız olur ve Traefik otomatik tekrar denemez —
  // bu buton DNS'in artık doğru IP'ye işaret ettiğini doğrulayıp domain
  // routing'i (ve dolayısıyla ACME doğrulamasını) yeniden tetikler (Faz 25).
  async function handleRetry() {
    setRetrying(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/ssl/retry`, { method: "POST" });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "SSL yeniden deneme başarısız");
      if (result.ssl?.ok) {
        toast.success("SSL sertifikası başarıyla alındı!");
      } else {
        toast.error("DNS doğru ama sertifika henüz oluşmadı — Let's Encrypt işlemi biraz zaman alabilir, birkaç dakika sonra tekrar deneyin.");
      }
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "SSL yeniden deneme başarısız");
    } finally {
      setRetrying(false);
    }
  }

  if (loading) return <div className="h-64 animate-pulse bg-card border border-border rounded-lg" />;

  if (!data?.ok) {
    return (
      <div className="space-y-3">
        <div className="bg-card border border-red-500/20 rounded-lg p-6" data-testid="ssl-error">
          <div className="flex items-center gap-3">
            <ShieldOff className="h-5 w-5 text-red-400" strokeWidth={1.5} />
            <div>
              <p className="text-sm font-medium text-red-300">SSL bilgisi alınamadı</p>
              <p className="text-[11px] text-zinc-500 mt-0.5">{data?.error ?? "Domain HTTPS'te değil"}</p>
              <p className="text-[11px] text-zinc-600 mt-1.5">
                Sonradan DNS eklediyseniz: Let&apos;s Encrypt sertifikası ilk site oluşturulduğunda DNS henüz
                yayılmamışsa alınamaz. DNS&apos;in artık doğru sunucuya işaret ettiğinden eminseniz aşağıdaki
                butonla yeniden deneyebilirsiniz.
              </p>
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={load} className="h-8 text-xs border-white/10">
            <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Yeniden Kontrol Et
          </Button>
          <Button
            size="sm" onClick={handleRetry} disabled={retrying}
            className="h-8 text-xs bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
            data-testid="ssl-retry-btn"
          >
            {retrying ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" strokeWidth={1.5} />}
            SSL&apos;i Yeniden Dene
          </Button>
        </div>
      </div>
    );
  }

  const days = data.daysRemaining ?? 0;
  const level = days > 30 ? { text: "text-emerald-400", bg: "bg-emerald-500/10 border-emerald-500/20", label: "Geçerli" }
              : days > 7  ? { text: "text-amber-400",   bg: "bg-amber-500/10 border-amber-500/20",     label: "Yakında yenilenecek" }
              : days >= 0 ? { text: "text-red-400",     bg: "bg-red-500/10 border-red-500/20",         label: "Süresi doluyor" }
                          : { text: "text-red-400",     bg: "bg-red-500/10 border-red-500/20",         label: "Süresi doldu" };

  return (
    <div className="space-y-4" data-testid="ssl-tab">
      <div className={`bg-card border rounded-lg p-6 ${level.bg}`}>
        <div className="flex items-center gap-3 mb-4">
          <ShieldCheck className={`h-8 w-8 ${level.text}`} strokeWidth={1.5} />
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-500 mb-1">{level.label}</p>
            <p className={`text-3xl font-bold font-[family-name:var(--font-heading)] ${level.text}`}>
              {days} <span className="text-sm font-medium text-zinc-500">gün kaldı</span>
            </p>
          </div>
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <SslRow label="Domain" value={data.domain} mono />
        <SslRow label="Konu (CN)" value={data.subject ?? "—"} mono />
        <SslRow label="Yayıncı" value={data.issuer ?? "—"} />
        <SslRow label="Geçerlilik başlangıcı" value={data.validFrom ? new Date(data.validFrom).toLocaleString("tr-TR") : "—"} icon={Calendar} />
        <SslRow label="Geçerlilik bitişi" value={data.validTo ? new Date(data.validTo).toLocaleString("tr-TR") : "—"} icon={Calendar} />
        <SslRow label="Fingerprint (SHA-256)" value={data.fingerprint ?? "—"} mono small />
        {data.altNames.length > 0 && (
          <SslRow label="Alternatif adlar" value={data.altNames.join(", ")} mono small />
        )}
      </div>

      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={load} className="h-8 text-xs border-white/10">
          <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Yeniden Kontrol Et
        </Button>
      </div>
    </div>
  );
}

function SslRow({ label, value, mono, small, icon: Icon }: {
  label: string; value: string; mono?: boolean; small?: boolean; icon?: typeof Fingerprint;
}) {
  return (
    <div className="flex items-start gap-4 px-5 py-3 border-b border-white/5 last:border-b-0">
      <div className="flex items-center gap-1.5 w-40 shrink-0">
        {Icon && <Icon className="h-3 w-3 text-zinc-600" strokeWidth={1.5} />}
        <p className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</p>
      </div>
      <p className={`flex-1 min-w-0 break-all ${mono ? "font-mono" : ""} ${small ? "text-[11px]" : "text-sm"} text-zinc-200`}>{value}</p>
    </div>
  );
}

/** Domain kalan süre + nameserver takibi (DomScan API — bkz. lib/domscan.ts).
 * GET → sadece DB'deki son sonucu gösterir (kredi tüketmez).
 * "Yeniden Kontrol Et" → canlı DomScan sorgusu tetikler (POST). */
function DomainTab({ siteId }: { siteId: string }) {
  const [data, setData] = useState<{
    domain: string; registrar: string | null; expiryDate: string | null;
    daysRemaining: number | null; nameServers: string[]; lastCheckedAt: string | null; error: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/domain-info`);
      setData(await res.json());
    } catch (e) {
      setData({ domain: "", registrar: null, expiryDate: null, daysRemaining: null, nameServers: [], lastCheckedAt: null, error: e instanceof Error ? e.message : "Hata" });
    } finally {
      setLoading(false);
    }
  }, [siteId]);

  useEffect(() => { queueMicrotask(load); }, [load]);

  async function recheck() {
    setChecking(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/domain-info`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) { toast.error(json.error ?? "Domain kontrolü başarısız"); return; }
      setData(json);
      toast.success("Domain bilgisi güncellendi");
    } catch {
      toast.error("Domain kontrolü başarısız");
    } finally {
      setChecking(false);
    }
  }

  if (loading) return <div className="h-64 animate-pulse bg-card border border-border rounded-lg" />;

  const days = data?.daysRemaining;
  const hasData = days !== null && days !== undefined;
  const level = !hasData
    ? { text: "text-zinc-400", bg: "bg-white/5 border-white/10", label: "Henüz kontrol edilmedi" }
    : (days as number) > 30 ? { text: "text-emerald-400", bg: "bg-emerald-500/10 border-emerald-500/20", label: "Sorun yok" }
    : (days as number) > 7  ? { text: "text-amber-400",   bg: "bg-amber-500/10 border-amber-500/20",     label: "Yakında yenilenmeli" }
    : (days as number) >= 0 ? { text: "text-red-400",     bg: "bg-red-500/10 border-red-500/20",         label: "Süresi doluyor" }
                            : { text: "text-red-400",     bg: "bg-red-500/10 border-red-500/20",         label: "Süresi doldu" };

  return (
    <div className="space-y-4" data-testid="domain-tab">
      <div className={`bg-card border rounded-lg p-6 ${level.bg}`}>
        <div className="flex items-center gap-3 mb-1">
          <Globe className={`h-8 w-8 ${level.text}`} strokeWidth={1.5} />
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-500 mb-1">{level.label}</p>
            {hasData ? (
              <p className={`text-3xl font-bold font-[family-name:var(--font-heading)] ${level.text}`} data-testid="domain-days-remaining">
                {days} <span className="text-sm font-medium text-zinc-500">gün kaldı</span>
              </p>
            ) : (
              <p className="text-sm text-zinc-500">&quot;Yeniden Kontrol Et&quot; ile DomScan üzerinden ilk sorguyu yapın</p>
            )}
          </div>
        </div>
        {data?.error && <p className="text-xs text-red-400 mt-3">{data.error}</p>}
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <SslRow label="Domain" value={data?.domain || "—"} mono />
        <SslRow label="Registrar" value={data?.registrar ?? "—"} />
        <SslRow label="Bitiş tarihi" value={data?.expiryDate ? new Date(data.expiryDate).toLocaleDateString("tr-TR") : "—"} icon={Calendar} />
        <SslRow label="Nameserver (NS)" value={data?.nameServers?.length ? data.nameServers.join(", ") : "—"} mono small />
        <SslRow label="Son kontrol" value={data?.lastCheckedAt ? new Date(data.lastCheckedAt).toLocaleString("tr-TR") : "Henüz yapılmadı"} icon={Calendar} small />
      </div>

      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={recheck} disabled={checking} className="h-8 text-xs border-white/10" data-testid="domain-recheck-btn">
          {checking ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} />} Yeniden Kontrol Et
        </Button>
      </div>
    </div>
  );
}

