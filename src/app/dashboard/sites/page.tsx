"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Globe, Plus, Trash2, ExternalLink, RefreshCw, Settings,
  DatabaseZap, Zap, Loader2, Search,
} from "lucide-react";
import Link from "next/link";
import { IconActionButton } from "@/components/icon-action-button";

interface WpSite {
  id: string;
  name: string;
  domain: string;
  status: "active" | "stopped" | "migrating" | "error";
  phpVersion: string | null;
  createdAt: string;
  domainExpiryDate: string | null;
}

const statusDotCls: Record<string, string> = {
  active: "status-dot-active",
  stopped: "inline-block h-2 w-2 rounded-full bg-zinc-500",
  migrating: "inline-block h-2 w-2 rounded-full bg-blue-400",
  error: "inline-block h-2 w-2 rounded-full bg-red-500",
};

const statusLabelCls: Record<string, string> = {
  active: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  stopped: "text-zinc-400 bg-white/5 border-white/10",
  migrating: "text-blue-400 bg-blue-500/10 border-blue-500/20",
  error: "text-red-400 bg-red-500/10 border-red-500/20",
};

const statusLabel: Record<string, string> = {
  active: "Aktif", stopped: "Durdurulmuş", migrating: "Taşınıyor", error: "Hata",
};

const emptyForm = {
  name: "", domain: "", wpAdminUser: "admin", wpAdminEmail: "", wpAdminPassword: "",
};

/** Kullanıcı ne yazarsa yazsın domaini temizler: https://, sondaki /, path vb. */
function cleanDomainInput(v: string): string {
  return v.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split("/")[0];
}

export default function SitesPage() {
  const [sites, setSites] = useState<WpSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [repairingDb, setRepairingDb] = useState<string | null>(null);
  const [clearingAllCache, setClearingAllCache] = useState(false);
  const [search, setSearch] = useState("");
  const [stackConnected, setStackConnected] = useState(false);

  async function fetchStackStatus() {
    try {
      const res = await fetch("/api/hosting-stack");
      const data = await res.json();
      setStackConnected(!!data.configured);
    } catch { /* sessizce yoksay */ }
  }

  async function fetchSites() {
    setLoading(true);
    try {
      const res = await fetch("/api/sites");
      const data = await res.json();
      if (!res.ok || !Array.isArray(data)) throw new Error(data?.error);
      setSites(data);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Siteler yüklenemedi");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { queueMicrotask(() => { fetchSites(); fetchStackStatus(); }); }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/sites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, domain: cleanDomainInput(form.domain) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error ?? "Hata");
      }
      toast.success("WordPress sitesi Paylaşımlı Container'da kuruldu!");
      setOpen(false);
      setForm(emptyForm);
      fetchSites();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Site eklenemedi");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`"${name}" sitesini silmek istediğinize emin misiniz?`)) return;
    try {
      const res = await fetch(`/api/sites?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Site silinemedi");
      toast.success("Site silindi");
      fetchSites();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Site silinemedi");
    }
  }

  async function handleRepairDb(id: string, name: string) {
    setRepairingDb(id);
    try {
      const res = await fetch(`/api/sites/${id}/repair-db`, { method: "POST" });
      const data = await res.json();
      if (res.ok) toast.success(`${name}: DB izinleri onarıldı`);
      else toast.error(data.error ?? "DB onarma başarısız");
    } catch {
      toast.error("DB onarma sırasında hata oluştu");
    } finally {
      setRepairingDb(null);
    }
  }

  async function handleClearAllCache() {
    setClearingAllCache(true);
    try {
      const res = await fetch("/api/cache/clear-all", { method: "POST" });
      const data = await res.json();
      if (res.ok) toast.success(`${data.successCount}/${data.total} sitenin önbelleği temizlendi`);
      else toast.error("Önbellek temizlenemedi");
    } catch {
      toast.error("Önbellek temizleme sırasında hata oluştu");
    } finally {
      setClearingAllCache(false);
    }
  }

  const filtered = sites.filter((s) =>
    !search || s.name.toLowerCase().includes(search.toLowerCase()) || s.domain.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="overline mb-2">Hosting · Paylaşımlı Container</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">WordPress Siteleri</h1>
          <p className="text-sm text-zinc-500 mt-1.5">Tüm WordPress sitelerinizi buradan yönetin</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleClearAllCache}
            disabled={clearingAllCache}
            data-testid="clear-all-cache-btn"
            className="h-8 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5"
          >
            {clearingAllCache ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Zap className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
            Tüm Cache
          </Button>
          <Button variant="ghost" size="sm" onClick={fetchSites} className="h-8 text-xs text-zinc-500 hover:text-white">
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />
            Yenile
          </Button>
          <Button size="sm" onClick={() => setOpen(true)} className="h-8 text-xs bg-primary hover:bg-primary/90 text-white" data-testid="add-site-btn">
            <Plus className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />
            Site Ekle
          </Button>
        </div>
      </div>

      {/* Search */}
      {sites.length > 3 && (
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" strokeWidth={1.5} />
          <Input
            placeholder="Site veya domain ara..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-sm bg-card border-border focus:border-blue-500/50"
          />
        </div>
      )}

      {/* Sites grid */}
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-36 animate-pulse bg-card border border-border rounded-lg" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-card border border-border rounded-lg flex flex-col items-center justify-center py-16 text-zinc-600">
          <Globe className="h-10 w-10 mb-4 opacity-20" strokeWidth={1} />
          <p className="text-base font-medium text-zinc-400">
            {search ? "Arama ile eşleşen site bulunamadı" : "Henüz site yok"}
          </p>
          <p className="text-sm mt-1 text-zinc-600">
            {search ? "Farklı bir terim deneyin" : "İlk WordPress sitenizi ekleyin."}
          </p>
          {!search && (
            <Button onClick={() => setOpen(true)} size="sm" className="mt-4 bg-primary hover:bg-primary/90 text-white text-xs">
              <Plus className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />
              İlk Siteyi Ekle
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((site) => (
            <div
              key={site.id}
              className="group bg-card border border-border rounded-lg hover:border-white/20 hover:bg-accent transition-all duration-200"
              data-testid={`site-card-${site.id}`}
            >
              <div className="p-4">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={statusDotCls[site.status]} />
                      <p className="text-sm font-semibold text-white truncate">{site.name}</p>
                    </div>
                    <p className="font-mono text-xs text-zinc-500 truncate mt-0.5">{site.domain}</p>
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded border shrink-0 ${statusLabelCls[site.status] ?? ""}`}>
                    {statusLabel[site.status] ?? site.status}
                  </span>
                </div>
                <div className="flex items-center gap-2 mb-3">
                  <span className="font-mono text-[11px] text-zinc-600 bg-white/5 px-2 py-0.5 rounded">
                    PHP {site.phpVersion ?? "8.3"}
                  </span>
                  {site.domainExpiryDate && (() => {
                    const days = Math.round((new Date(site.domainExpiryDate!).getTime() - Date.now()) / 86400000);
                    const cls = days > 30 ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                              : days > 7  ? "text-amber-400 bg-amber-500/10 border-amber-500/20"
                                          : "text-red-400 bg-red-500/10 border-red-500/20";
                    return (
                      <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded border ${cls}`} data-testid={`domain-expiry-badge-${site.id}`}>
                        <Globe className="h-2.5 w-2.5" strokeWidth={2} /> {days} gün
                      </span>
                    );
                  })()}
                </div>
                <div className="flex items-center gap-1.5">
                  <Link href={`/dashboard/sites/${site.id}`} className="flex-1" data-testid={`manage-site-${site.id}`}>
                    <Button size="sm" className="w-full h-8 text-xs bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 border border-blue-500/20 hover:border-blue-500/40 gap-1.5 font-medium">
                      <Settings className="h-3 w-3" strokeWidth={1.5} />
                      Yönet
                    </Button>
                  </Link>
                  <IconActionButton
                    icon={ExternalLink}
                    label="WP Admin'i Aç"
                    onClick={() => window.open(`https://${site.domain}/wp-admin`, "_blank")}
                    testId={`wp-admin-${site.id}`}
                  />
                  <IconActionButton
                    icon={DatabaseZap}
                    label="DB İzinlerini Onar"
                    tone="warn"
                    onClick={() => handleRepairDb(site.id, site.name)}
                    disabled={repairingDb === site.id}
                    loading={repairingDb === site.id}
                    testId={`repair-db-btn-${site.id}`}
                  />
                  <div className="pl-1 ml-0.5 border-l border-white/10">
                    <IconActionButton
                      icon={Trash2}
                      label="Siteyi Sil"
                      tone="danger"
                      onClick={() => handleDelete(site.id, site.name)}
                      testId={`delete-site-${site.id}`}
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add site dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Yeni WordPress Sitesi</DialogTitle>
          </DialogHeader>
          {!stackConnected && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 text-xs text-amber-300" data-testid="stack-not-connected-warning">
              Paylaşımlı Hosting Container henüz bağlı değil. Önce Ayarlar &gt; Paylaşımlı Hosting sayfasından bağlayın.
            </div>
          )}
          <form onSubmit={handleAdd} className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400 uppercase tracking-wider">Site Adı</Label>
              <Input placeholder="Blog Sitem" value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })} required
                className="bg-white/5 border-white/10" data-testid="site-name-input" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400 uppercase tracking-wider">Domain</Label>
              <Input placeholder="blogsitem.com" value={form.domain}
                onChange={(e) => setForm({ ...form, domain: e.target.value })}
                onBlur={(e) => setForm({ ...form, domain: cleanDomainInput(e.target.value) })}
                required
                className="bg-white/5 border-white/10" data-testid="site-domain-input" />
              <p className="text-[11px] text-zinc-600">Sadece domain yazın (ör. <span className="font-mono">site.com</span>) — https:// veya sondaki / otomatik temizlenir.</p>
            </div>

            <div className="border-t border-border pt-4 space-y-4">
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">WordPress Yönetici Bilgileri</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400 uppercase tracking-wider">WP Admin Kullanıcı</Label>
                  <Input placeholder="admin" value={form.wpAdminUser}
                    onChange={(e) => setForm({ ...form, wpAdminUser: e.target.value })} required
                    className="bg-white/5 border-white/10" data-testid="wp-admin-user-input" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400 uppercase tracking-wider">WP Admin E-posta</Label>
                  <Input type="email" placeholder="admin@site.com" value={form.wpAdminEmail}
                    onChange={(e) => setForm({ ...form, wpAdminEmail: e.target.value })} required
                    className="bg-white/5 border-white/10" data-testid="wp-admin-email-input" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400 uppercase tracking-wider">WP Admin Şifre</Label>
                <Input type="password" placeholder="Güçlü bir şifre" value={form.wpAdminPassword}
                  onChange={(e) => setForm({ ...form, wpAdminPassword: e.target.value })} required
                  className="bg-white/5 border-white/10" data-testid="wp-admin-password-input" />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5" data-testid="add-site-cancel-btn">İptal</Button>
              <Button type="submit" disabled={saving || !stackConnected} className="bg-primary hover:bg-primary/90 text-white" data-testid="add-site-submit-btn">
                {saving ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Kuruluyor...</> : "Oluştur"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
