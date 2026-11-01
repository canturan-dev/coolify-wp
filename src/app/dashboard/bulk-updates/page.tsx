"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Package, RefreshCw, Loader2, AlertTriangle, CheckCircle2, ArrowUpCircle, Zap } from "lucide-react";

interface SiteUpdate {
  siteId: string;
  domain: string;
  name: string;
  core: number;
  plugins: number;
  themes: number;
  error?: string;
}

const cardCls = "bg-card border border-border rounded-lg";

export default function BulkUpdatesPage() {
  const [rows, setRows] = useState<SiteUpdate[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState<{ type: "core" | "plugins" | "themes" | "all" } | null>(null);
  const [report, setReport] = useState<Array<{ domain: string; ok: boolean; error?: string; output?: string }>>([]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/bulk-updates");
      if (!res.ok) throw new Error((await res.json()).error);
      setRows(await res.json());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Güncellemeler yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(fetchData); }, [fetchData]);

  const totalCore = rows.reduce((s, r) => s + r.core, 0);
  const totalPlugins = rows.reduce((s, r) => s + r.plugins, 0);
  const totalThemes = rows.reduce((s, r) => s + r.themes, 0);

  const toggleAll = () => {
    if (selected.size === rows.length) setSelected(new Set());
    else setSelected(new Set(rows.map((r) => r.siteId)));
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id); else s.add(id);
      return s;
    });
  };

  async function runUpdate(type: "core" | "plugins" | "themes" | "all") {
    setConfirm(null);
    setRunning(true);
    setReport([]);
    try {
      const siteIds = selected.size > 0 ? Array.from(selected) : undefined;
      const res = await fetch("/api/bulk-updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, siteIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setReport(data.report ?? []);
      const ok = (data.report ?? []).filter((r: { ok: boolean }) => r.ok).length;
      const fail = (data.report ?? []).length - ok;
      toast.success(`Güncelleme tamamlandı: ${ok} başarılı${fail ? `, ${fail} başarısız` : ""}`);
      fetchData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Güncelleme başarısız");
    } finally {
      setRunning(false);
    }
  }

  const scope = selected.size > 0 ? `${selected.size} seçili site` : "TÜM siteler";

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="overline mb-2">Bakım · WordPress Güncellemeleri</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Toplu Güncelleme</h1>
          <p className="text-sm text-zinc-500 mt-1.5">Tüm sitelerdeki core, eklenti ve tema güncellemelerini tek yerden yönetin</p>
        </div>
        <Button variant="ghost" size="sm" onClick={fetchData} disabled={loading} className="h-8 text-xs text-zinc-500 hover:text-white" data-testid="bulk-refresh">
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
          Yeniden Tara
        </Button>
      </div>

      {/* Özet + toplu aksiyon butonları */}
      <div className="grid grid-cols-3 gap-4">
        <StatCard label="WordPress Core" value={totalCore} color="text-blue-400" borderCol="border-blue-500/20 bg-blue-500/5"
          disabled={running || totalCore === 0} onClick={() => setConfirm({ type: "core" })} btnTestId="bulk-core-btn" />
        <StatCard label="Eklentiler" value={totalPlugins} color="text-emerald-400" borderCol="border-emerald-500/20 bg-emerald-500/5"
          disabled={running || totalPlugins === 0} onClick={() => setConfirm({ type: "plugins" })} btnTestId="bulk-plugins-btn" />
        <StatCard label="Temalar" value={totalThemes} color="text-violet-400" borderCol="border-violet-500/20 bg-violet-500/5"
          disabled={running || totalThemes === 0} onClick={() => setConfirm({ type: "themes" })} btnTestId="bulk-themes-btn" />
      </div>

      <div className="flex items-center justify-between">
        <p className="text-xs text-zinc-500">
          {selected.size > 0
            ? <>Seçili: <span className="text-blue-400 font-medium">{selected.size}</span> site · Aksiyon bu sitelere uygulanır</>
            : "Site seçilmediğinde toplu güncelleme TÜM sitelere uygulanır"}
        </p>
        <Button
          size="sm" disabled={running || (totalCore + totalPlugins + totalThemes) === 0}
          onClick={() => setConfirm({ type: "all" })}
          className="bg-primary hover:bg-primary/90 text-white h-8"
          data-testid="bulk-all-btn"
        >
          {running ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Zap className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
          Hepsini Güncelle
        </Button>
      </div>

      {/* Site listesi */}
      {loading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => <div key={i} className="h-14 animate-pulse bg-card rounded-lg" />)}
        </div>
      ) : rows.length === 0 ? (
        <div className={`${cardCls} flex flex-col items-center justify-center py-16 text-zinc-600`}>
          <Package className="h-10 w-10 mb-4 opacity-20" strokeWidth={1} />
          <p className="text-sm">Site bulunamadı</p>
        </div>
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="flex items-center gap-3 px-4 py-2.5 border-b border-border bg-white/[0.02]">
            <input
              type="checkbox"
              checked={selected.size === rows.length && rows.length > 0}
              onChange={toggleAll}
              className="h-4 w-4 rounded border-white/20 bg-transparent"
              data-testid="bulk-select-all"
            />
            <p className="text-[10px] uppercase tracking-wider text-zinc-500 flex-1">Site</p>
            <p className="text-[10px] uppercase tracking-wider text-zinc-500 w-16 text-right">Core</p>
            <p className="text-[10px] uppercase tracking-wider text-zinc-500 w-20 text-right">Eklenti</p>
            <p className="text-[10px] uppercase tracking-wider text-zinc-500 w-16 text-right">Tema</p>
          </div>
          {rows.map((r) => {
            const total = r.core + r.plugins + r.themes;
            const isSel = selected.has(r.siteId);
            return (
              <div key={r.siteId}
                className={`flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors border-t border-white/5 ${isSel ? "bg-primary/5" : ""}`}
                data-testid={`bulk-row-${r.siteId}`}
              >
                <input
                  type="checkbox" checked={isSel} onChange={() => toggle(r.siteId)}
                  className="h-4 w-4 rounded border-white/20 bg-transparent"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">{r.name}</p>
                  <p className="font-mono text-[11px] text-zinc-600 truncate">{r.domain}</p>
                  {r.error && (
                    <p className="text-[11px] text-red-400 mt-0.5 truncate flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3" strokeWidth={1.5} />
                      {r.error}
                    </p>
                  )}
                </div>
                <UpdateBadge value={r.core} color="text-blue-400" width="w-16" />
                <UpdateBadge value={r.plugins} color="text-emerald-400" width="w-20" />
                <UpdateBadge value={r.themes} color="text-violet-400" width="w-16" />
                {total === 0 && !r.error && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500/50 shrink-0" strokeWidth={1.5} />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Son çalıştırma raporu */}
      {report.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-zinc-300 mb-3 font-[family-name:var(--font-heading)]">Son Rapor</h2>
          <div className={`${cardCls} overflow-hidden`} data-testid="bulk-report">
            {report.map((r, i) => (
              <div key={i} className={`flex items-center gap-2 px-4 py-2.5 ${i > 0 ? "border-t border-white/5" : ""}`}>
                {r.ok
                  ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" strokeWidth={1.5} />
                  : <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" strokeWidth={1.5} />}
                <span className="font-mono text-xs text-zinc-400 flex-1 truncate">{r.domain}</span>
                {!r.ok && <span className="text-[11px] text-red-400 truncate max-w-xs">{r.error}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent className="bg-card border-white/10" data-testid="bulk-confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-[family-name:var(--font-heading)] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400" strokeWidth={1.5} />
              Toplu güncelleme onayı
            </AlertDialogTitle>
            <AlertDialogDescription className="text-zinc-500">
              {scope} üzerinde <strong className="text-white">{confirm?.type === "all" ? "TÜM güncellemeler" : confirm?.type === "core" ? "WordPress core" : confirm?.type === "plugins" ? "tüm eklentiler" : "tüm temalar"}</strong> uygulanacak.
              Güncelleme sırasında siteler kısa süreyle yavaşlayabilir. Yedek almanız önerilir.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/10 bg-transparent text-zinc-400 hover:text-white hover:bg-white/5">İptal</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirm && runUpdate(confirm.type)} className="bg-primary hover:bg-primary/90" data-testid="bulk-confirm-btn">
              Başlat
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function StatCard({ label, value, color, borderCol, disabled, onClick, btnTestId }: {
  label: string; value: number; color: string; borderCol: string;
  disabled: boolean; onClick: () => void; btnTestId: string;
}) {
  return (
    <div className={`${cardCls} ${borderCol} p-5`}>
      <div className={`text-3xl font-bold ${value === 0 ? "text-zinc-600" : color}`}>{value}</div>
      <p className="text-xs text-zinc-500 mt-1">{label}</p>
      <Button size="sm" variant="outline" disabled={disabled} onClick={onClick}
        className="mt-3 h-7 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 w-full"
        data-testid={btnTestId}
      >
        <ArrowUpCircle className="h-3 w-3 mr-1.5" strokeWidth={1.5} />
        Hepsini Güncelle
      </Button>
    </div>
  );
}

function UpdateBadge({ value, color, width }: { value: number; color: string; width: string }) {
  return (
    <span className={`${width} text-right font-mono text-sm font-semibold ${value === 0 ? "text-zinc-700" : color}`}>
      {value === 0 ? "—" : value}
    </span>
  );
}
