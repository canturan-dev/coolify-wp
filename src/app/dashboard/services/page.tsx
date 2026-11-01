"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Server, RefreshCw, RotateCcw, Loader2, Cpu, MemoryStick, AlertTriangle, Copy } from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";

/** Ham container ID'leri ("openlitespeed-op03h7ts...-212058220908") kullanıcıya
 * çirkin/anlamsız görünür — sadece ilk kısmı gösterip kopyalama imkanı sunuyoruz,
 * tam ID tooltip'te kalıyor. */
function shortenContainerId(id: string): string {
  return id.length <= 22 ? id : `${id.slice(0, 18)}…`;
}

interface ServiceInfo {
  key: string;
  label: string;
  desc: string;
  restartable: boolean;
  container: string;
  state: string;
  status: string;
  cpu: string | null;
  mem: string | null;
}

const cardCls = "bg-card border border-border rounded-lg";

export default function ServicesPage() {
  const [services, setServices] = useState<ServiceInfo[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [restarting, setRestarting] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ServiceInfo | null>(null);

  const fetchServices = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/services");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Servisler yüklenemedi");
      setConfigured(!!data.configured);
      setServices(data.services ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Servisler yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(() => fetchServices()); }, [fetchServices]);

  async function handleRestart(svc: ServiceInfo) {
    setConfirmTarget(null);
    setRestarting(svc.key);
    try {
      const res = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: svc.key }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Restart başarısız");
      toast.success(`${svc.label} yeniden başlatıldı`);
      setTimeout(() => fetchServices(true), 3000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Restart başarısız");
    } finally {
      setRestarting(null);
    }
  }

  const stateBadge = (state: string) => {
    const running = state === "running";
    return (
      <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
        running
          ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
          : "text-red-400 bg-red-500/10 border-red-500/20"
      }`}>
        {running ? "Çalışıyor" : state === "exited" ? "Durdu" : state}
      </span>
    );
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="overline mb-2">Altyapı · Docker Container&apos;ları</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Servisler</h1>
          <p className="text-sm text-zinc-500 mt-1.5">Paylaşımlı hosting container&apos;larının canlı durumu ve kontrolü</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => fetchServices()} disabled={loading} className="h-8 text-xs text-zinc-500 hover:text-white" data-testid="refresh-services-btn">
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
          Yenile
        </Button>
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[...Array(4)].map((_, i) => <div key={i} className="h-32 animate-pulse bg-card border border-border rounded-lg" />)}
        </div>
      ) : !configured ? (
        <div className={`${cardCls} flex flex-col items-center justify-center py-16 text-zinc-600`} data-testid="services-not-configured">
          <Server className="h-10 w-10 mb-4 opacity-20" strokeWidth={1} />
          <p className="text-base font-medium text-zinc-400">Paylaşımlı Hosting Container bağlı değil</p>
          <Link href="/dashboard/settings" className="text-xs text-blue-400 mt-2">Ayarlar &gt; Paylaşımlı Hosting&apos;den bağlayın →</Link>
        </div>
      ) : services.length === 0 ? (
        <div className={`${cardCls} flex flex-col items-center justify-center py-16 text-zinc-600`}>
          <Server className="h-10 w-10 mb-4 opacity-20" strokeWidth={1} />
          <p className="text-sm">Container bulunamadı — stack çalışıyor mu?</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {services.map((svc) => (
            <div key={svc.key} className={`${cardCls} p-5`} data-testid={`service-card-${svc.key}`}>
              <div className="flex items-start justify-between gap-2 mb-1">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600/10 ring-1 ring-blue-500/20">
                    <Server className="h-4 w-4 text-blue-400" strokeWidth={1.5} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">{svc.label}</p>
                    <p className="text-[11px] text-zinc-500">{svc.desc}</p>
                  </div>
                </div>
                {stateBadge(svc.state)}
              </div>

              <div className="flex items-center gap-1.5 mt-3">
                <Tooltip>
                  <TooltipTrigger render={<span className="font-mono text-[10px] text-zinc-600" />}>
                    {shortenContainerId(svc.container)}
                  </TooltipTrigger>
                  <TooltipContent className="font-mono">{svc.container}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        className="text-zinc-600 hover:text-zinc-300 transition-colors"
                        onClick={() => {
                          navigator.clipboard.writeText(svc.container).then(
                            () => toast.success("Container ID kopyalandı"),
                            () => toast.error("Kopyalanamadı"),
                          );
                        }}
                        data-testid={`copy-container-id-${svc.key}`}
                      />
                    }
                  >
                    <Copy className="h-2.5 w-2.5" strokeWidth={1.5} />
                  </TooltipTrigger>
                  <TooltipContent>Kopyala</TooltipContent>
                </Tooltip>
              </div>
              <p className="text-[11px] text-zinc-500 mt-0.5">{svc.status}</p>

              <div className="flex items-center justify-between mt-4">
                <div className="flex items-center gap-3 text-[11px] text-zinc-500 font-mono">
                  {svc.cpu && (
                    <span className="flex items-center gap-1"><Cpu className="h-3 w-3" strokeWidth={1.5} />{svc.cpu}</span>
                  )}
                  {svc.mem && (
                    <span className="flex items-center gap-1"><MemoryStick className="h-3 w-3" strokeWidth={1.5} />{svc.mem}</span>
                  )}
                </div>
                {svc.restartable && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!!restarting}
                    onClick={() => setConfirmTarget(svc)}
                    className="h-7 text-xs border-white/10 text-zinc-400 hover:text-amber-300 hover:border-amber-500/30 hover:bg-amber-500/5"
                    data-testid={`restart-service-${svc.key}`}
                  >
                    {restarting === svc.key ? (
                      <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> Başlatılıyor...</>
                    ) : (
                      <><RotateCcw className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Restart</>
                    )}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <AlertDialog open={!!confirmTarget} onOpenChange={(o) => !o && setConfirmTarget(null)}>
        <AlertDialogContent className="bg-card border-white/10" data-testid="restart-confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-[family-name:var(--font-heading)] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400" strokeWidth={1.5} />
              {confirmTarget?.label} yeniden başlatılsın mı?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-zinc-500">
              {confirmTarget?.key === "mysql"
                ? "MySQL yeniden başlarken TÜM WordPress siteleri birkaç saniye veritabanına erişemez."
                : confirmTarget?.key === "openlitespeed"
                ? "Web sunucusu yeniden başlarken TÜM siteler birkaç saniye erişilemez olur."
                : "Servis birkaç saniyeliğine kesintiye uğrayabilir."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 bg-transparent" data-testid="restart-cancel-btn">İptal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmTarget && handleRestart(confirmTarget)}
              className="bg-amber-600 hover:bg-amber-700 text-white"
              data-testid="restart-confirm-btn"
            >
              Yeniden Başlat
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
