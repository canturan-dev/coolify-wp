"use client";

import { useEffect, useState } from "react";
import { Cpu, HardDrive, MemoryStick, Server, Clock, AlertCircle, AlertOctagon } from "lucide-react";

interface ServerMetrics {
  ok: boolean;
  cpu: { count: number; loadAvg: [number, number, number]; usagePercent: number } | null;
  memory: { totalMb: number; usedMb: number; availableMb: number; usagePercent: number } | null;
  disk: { totalGb: number; usedGb: number; availableGb: number; usagePercent: number; mount: string } | null;
  uptime: string | null;
  containers: { running: number; total: number } | null;
  error?: string;
}

const cardCls = "bg-card border border-border rounded-lg p-5";

function colorFor(pct: number) {
  if (pct < 60) return { text: "text-emerald-400", bar: "bg-emerald-500", track: "bg-emerald-500/10" };
  if (pct < 85) return { text: "text-amber-400", bar: "bg-amber-500", track: "bg-amber-500/10" };
  return { text: "text-red-400", bar: "bg-red-500", track: "bg-red-500/10" };
}

function formatMem(mb: number): string {
  if (mb < 1024) return `${mb} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

export function ServerMetricsWidget() {
  const [data, setData] = useState<ServerMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    async function tick() {
      try {
        const res = await fetch("/api/metrics", { cache: "no-store" });
        if (!mounted) return;
        if (res.ok) setData(await res.json());
      } catch { /* ignore */ }
      setLoading(false);
    }
    tick();
    const t = setInterval(tick, 10000); // 10sn'de bir güncelle
    return () => { mounted = false; clearInterval(t); };
  }, []);

  if (loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="metrics-loading">
        {[...Array(4)].map((_, i) => <div key={i} className="h-32 animate-pulse bg-card border border-border rounded-lg" />)}
      </div>
    );
  }

  if (!data?.ok) {
    return (
      <div className={`${cardCls} flex items-center gap-3 border-amber-500/20 bg-amber-500/5`} data-testid="metrics-unavailable">
        <AlertCircle className="h-5 w-5 text-amber-400" strokeWidth={1.5} />
        <div>
          <p className="text-sm font-medium text-amber-300">Sunucu metrikleri alınamıyor</p>
          <p className="text-[11px] text-zinc-500">{data?.error ?? "Bağlantı hatası"}</p>
        </div>
      </div>
    );
  }

  const cpu = data.cpu!, mem = data.memory!, disk = data.disk!;
  const cpuC = colorFor(cpu.usagePercent), memC = colorFor(mem.usagePercent), diskC = colorFor(disk.usagePercent);

  // Kritik eşik (>=85%) — tek bir metrik dahi eşiği aşarsa göze batan
  // kırmızı bir uyarı banner'ı gösteriyoruz (Faz 27 design blueprint madde 8).
  const critical = [
    { label: "Disk", pct: disk.usagePercent },
    { label: "Bellek", pct: mem.usagePercent },
    { label: "CPU", pct: cpu.usagePercent },
  ].filter((m) => m.pct >= 85);

  return (
    <div>
      {critical.length > 0 && (
        <div
          className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 mb-4 animate-in fade-in"
          data-testid="critical-metric-alert"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 animate-ping" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
          </span>
          <AlertOctagon className="h-4 w-4 text-red-400 shrink-0" strokeWidth={1.5} />
          <p className="text-sm text-red-200">
            <span className="font-semibold">Kritik kaynak kullanımı:</span>{" "}
            {critical.map((m) => `${m.label} %${m.pct}`).join(" · ")} — yakında müdahale gerekebilir.
          </p>
        </div>
      )}
      <p className="overline mb-3">Canlı Sunucu Durumu · 10sn güncellenme</p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="metrics-widget">
        {/* CPU */}
        <MetricCard icon={Cpu} label="CPU" value={`${cpu.usagePercent}%`} textCls={cpuC.text} data-testid="metric-cpu">
          <Bar percent={cpu.usagePercent} barCls={cpuC.bar} trackCls={cpuC.track} />
          <p className="font-mono text-[10px] text-zinc-600 mt-2">
            {cpu.count} cores · load {cpu.loadAvg.map((n) => n.toFixed(2)).join(" ")}
          </p>
        </MetricCard>

        {/* Memory */}
        <MetricCard icon={MemoryStick} label="Bellek" value={`${mem.usagePercent}%`} textCls={memC.text} data-testid="metric-memory">
          <Bar percent={mem.usagePercent} barCls={memC.bar} trackCls={memC.track} />
          <p className="font-mono text-[10px] text-zinc-600 mt-2">
            {formatMem(mem.usedMb)} / {formatMem(mem.totalMb)}
          </p>
        </MetricCard>

        {/* Disk */}
        <MetricCard icon={HardDrive} label="Disk" value={`${disk.usagePercent}%`} textCls={diskC.text} data-testid="metric-disk">
          <Bar percent={disk.usagePercent} barCls={diskC.bar} trackCls={diskC.track} />
          <p className="font-mono text-[10px] text-zinc-600 mt-2">
            {disk.usedGb}G / {disk.totalGb}G · {disk.mount}
          </p>
        </MetricCard>

        {/* Container + Uptime */}
        <MetricCard icon={Server} label="Container" value={`${data.containers?.running ?? 0}`} textCls="text-blue-400" data-testid="metric-containers">
          <p className="text-[11px] text-zinc-500">
            {data.containers?.running ?? 0} çalışıyor / {data.containers?.total ?? 0} toplam
          </p>
          {data.uptime && (
            <p className="font-mono text-[10px] text-zinc-600 mt-2 truncate flex items-center gap-1">
              <Clock className="h-3 w-3" strokeWidth={1.5} /> {data.uptime}
            </p>
          )}
        </MetricCard>
      </div>
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, textCls, children, ...rest }: {
  icon: typeof Cpu; label: string; value: string; textCls: string;
  children: React.ReactNode;
} & Record<string, unknown>) {
  return (
    <div className={cardCls} {...rest}>
      <div className="flex items-center gap-2 mb-2.5">
        <Icon className="h-3.5 w-3.5 text-zinc-500" strokeWidth={1.5} />
        <p className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</p>
      </div>
      <p className={`text-3xl font-bold font-[family-name:var(--font-heading)] ${textCls}`}>{value}</p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Bar({ percent, barCls, trackCls }: { percent: number; barCls: string; trackCls: string }) {
  return (
    <div className={`h-1.5 rounded-full overflow-hidden ${trackCls}`}>
      <div className={`h-full ${barCls} transition-all duration-500`} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </div>
  );
}
