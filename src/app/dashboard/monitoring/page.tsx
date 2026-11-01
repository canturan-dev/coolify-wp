"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Activity, RefreshCw, ExternalLink, Loader2, Zap } from "lucide-react";

interface MonitorEntry {
  siteId: string;
  siteName?: string | null;
  siteDomain?: string | null;
  status: "up" | "down" | "slow" | "unknown";
  responseTimeMs?: number | null;
  statusCode?: number | null;
  checkedAt?: string | null;
}

const cardCls = "bg-card border rounded-lg";

const statusMap: Record<string, {
  label: string; dotCls: string; textCls: string; borderCls: string; bgCls: string;
}> = {
  up:      { label: "Çevrimiçi",  dotCls: "status-dot-active",                                  textCls: "text-emerald-400", borderCls: "border-emerald-500/20", bgCls: "bg-emerald-500/5" },
  slow:    { label: "Yavaş",      dotCls: "inline-block h-2 w-2 rounded-full bg-amber-400",     textCls: "text-amber-400",   borderCls: "border-amber-500/20",   bgCls: "bg-amber-500/5"  },
  down:    { label: "Çevrimdışı", dotCls: "inline-block h-2 w-2 rounded-full bg-red-500",       textCls: "text-red-400",     borderCls: "border-red-500/20",     bgCls: "bg-red-500/5"    },
  unknown: { label: "Bilinmiyor", dotCls: "inline-block h-2 w-2 rounded-full bg-zinc-600",      textCls: "text-zinc-500",    borderCls: "border-border",        bgCls: ""                },
};

export default function MonitoringPage() {
  const [data, setData] = useState<MonitorEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState<string | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);

  async function fetchData() {
    setLoading(true);
    try {
      const res = await fetch("/api/monitor");
      if (!res.ok) throw new Error((await res.json()).error ?? "Hata");
      setData(await res.json());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "İzleme verileri yüklenemedi");
    } finally {
      setLoading(false);
    }
  }

  async function checkAll() {
    setCheckingAll(true);
    try {
      const res = await fetch("/api/monitor", { method: "POST" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Kontrol başlatılamadı");
      toast.success("Tüm siteler kontrol ediliyor...");
      setTimeout(fetchData, 4000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kontrol başlatılamadı");
    } finally {
      setTimeout(() => setCheckingAll(false), 4000);
    }
  }

  async function checkSite(siteId: string) {
    setChecking(siteId);
    try {
      const res = await fetch(`/api/monitor/${siteId}`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Hata");
      const updated: MonitorEntry = await res.json();
      setData((prev) =>
        prev.map((d) => (d.siteId === siteId ? { ...d, ...updated } : d))
      );
      toast.success("Site kontrol edildi");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kontrol başarısız");
    } finally {
      setChecking(null);
    }
  }

  useEffect(() => { queueMicrotask(fetchData); }, []);

  const upCount      = data.filter((d) => d.status === "up").length;
  const downCount    = data.filter((d) => d.status === "down").length;
  const slowCount    = data.filter((d) => d.status === "slow").length;
  const unknownCount = data.filter((d) => d.status === "unknown" || !d.status).length;

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="overline mb-2">Uptime · Erişilebilirlik</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Site İzleme</h1>
          <p className="text-sm text-zinc-500 mt-1.5">WordPress sitelerinizin erişilebilirlik durumu</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline" size="sm" onClick={checkAll} disabled={checkingAll || loading}
            className="h-8 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5"
            data-testid="check-all-btn"
          >
            {checkingAll
              ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              : <Zap className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} />}
            Tümünü Kontrol Et
          </Button>
          <Button
            variant="ghost" size="sm" onClick={fetchData} disabled={loading}
            className="h-8 w-8 p-0 text-zinc-500 hover:text-white hover:bg-white/5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: "Çevrimiçi",  value: upCount,      color: "text-emerald-400", border: "border-emerald-500/20 bg-emerald-500/5" },
          { label: "Yavaş",      value: slowCount,     color: slowCount > 0 ? "text-amber-400" : "text-zinc-600",  border: slowCount > 0 ? "border-amber-500/20 bg-amber-500/5" : "border-border" },
          { label: "Çevrimdışı", value: downCount,     color: downCount > 0 ? "text-red-400" : "text-zinc-600",   border: downCount > 0 ? "border-red-500/20 bg-red-500/5" : "border-border" },
          { label: "Bilinmiyor", value: unknownCount,  color: "text-zinc-500",   border: "border-border" },
        ].map(({ label, value, color, border }) => (
          <div key={label} className={`${cardCls} ${border} p-5`}>
            <div className={`text-3xl font-bold ${color}`}>{value}</div>
            <p className="text-xs text-zinc-500 mt-1">{label}</p>
          </div>
        ))}
      </div>

      {/* Cards */}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-36 animate-pulse bg-card rounded-lg border border-border" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <div className={`${cardCls} border-border flex flex-col items-center justify-center py-16 text-zinc-600`}>
          <Activity className="h-10 w-10 mb-4 opacity-20" strokeWidth={1} />
          <p className="text-sm font-medium text-zinc-400">İzlenecek site yok</p>
          <p className="text-xs text-zinc-600 mt-1">Siteler eklendiğinde otomatik izlemeye alınır</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.map((entry) => {
            const s = statusMap[entry.status] ?? statusMap.unknown;
            const domain = entry.siteDomain ?? entry.siteId;
            const name = entry.siteName ?? domain;
            return (
              <div
                key={entry.siteId}
                className={`${cardCls} ${s.borderCls} ${s.bgCls} p-4`}
                data-testid={`monitor-card-${entry.siteId}`}
              >
                {/* Site name + status */}
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={s.dotCls} />
                      <p className="text-sm font-semibold text-white truncate">{name}</p>
                    </div>
                    <a
                      href={`https://${domain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[11px] text-zinc-500 hover:text-zinc-300 flex items-center gap-1 transition-colors"
                    >
                      {domain}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded border shrink-0 ${s.textCls} border-current/30 bg-current/5`}>
                    {s.label}
                  </span>
                </div>

                {/* Metrics */}
                <div className="flex items-center gap-4 mb-3">
                  {entry.responseTimeMs != null && (
                    <div>
                      <p className="text-[10px] text-zinc-600 uppercase tracking-wider">Yanıt</p>
                      <p className={`font-mono text-xs font-semibold mt-0.5 ${
                        entry.responseTimeMs < 500 ? "text-emerald-400" :
                        entry.responseTimeMs < 1500 ? "text-amber-400" : "text-red-400"
                      }`}>
                        {entry.responseTimeMs}ms
                      </p>
                    </div>
                  )}
                  {entry.statusCode != null && (
                    <div>
                      <p className="text-[10px] text-zinc-600 uppercase tracking-wider">HTTP</p>
                      <p className={`font-mono text-xs font-semibold mt-0.5 ${
                        entry.statusCode < 400 ? "text-emerald-400" : "text-red-400"
                      }`}>
                        {entry.statusCode}
                      </p>
                    </div>
                  )}
                  {entry.checkedAt && (
                    <div>
                      <p className="text-[10px] text-zinc-600 uppercase tracking-wider">Kontrol</p>
                      <p className="font-mono text-[11px] text-zinc-600 mt-0.5">
                        {new Date(entry.checkedAt).toLocaleTimeString("tr-TR", {
                          hour: "2-digit", minute: "2-digit",
                        })}
                      </p>
                    </div>
                  )}
                  {!entry.checkedAt && (
                    <p className="text-[11px] text-zinc-600">Henüz kontrol edilmedi</p>
                  )}
                </div>

                {/* Check button */}
                <Button
                  variant="outline" size="sm"
                  onClick={() => checkSite(entry.siteId)}
                  disabled={checking === entry.siteId || checkingAll}
                  className="w-full h-7 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5"
                  data-testid={`check-site-${entry.siteId}`}
                >
                  {checking === entry.siteId ? (
                    <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} />
                  )}
                  Şimdi Kontrol Et
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
