"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { FileText, Loader2, RefreshCw, Trash2, Download } from "lucide-react";

interface DebugLogState {
  debugEnabled: boolean;
  debugLogEnabled: boolean;
  exists: boolean;
  sizeBytes: number;
  truncated: boolean;
  content: string;
}

const cardCls = "bg-card border border-border rounded-lg";
const btnOutline = "border-white/10 text-zinc-400 hover:text-white hover:bg-white/5";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DebugLogTab({ siteId }: { siteId: string }) {
  const [state, setState] = useState<DebugLogState | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchLog = useCallback(async () => {
    try {
      const res = await fetch(`/api/sites/${siteId}/debug-log`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setState(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Debug log yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, [siteId]);

  useEffect(() => { queueMicrotask(fetchLog); }, [fetchLog]);

  useEffect(() => {
    if (autoRefresh) {
      pollRef.current = setInterval(fetchLog, 5000);
    } else if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [autoRefresh, fetchLog]);

  async function toggleDebug(enable: boolean) {
    setToggling(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/debug-log`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: enable ? "enable" : "disable" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(enable ? "Debug modu açıldı (WP_DEBUG + WP_DEBUG_LOG)" : "Debug modu kapatıldı");
      fetchLog();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      setToggling(false);
    }
  }

  async function clearLog() {
    setClearing(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/debug-log`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success("Log dosyası temizlendi");
      setConfirmClearOpen(false);
      fetchLog();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Log temizlenemedi");
    } finally {
      setClearing(false);
    }
  }

  if (loading) {
    return <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-12 animate-pulse bg-card rounded-lg" />)}</div>;
  }
  if (!state) return null;

  return (
    <div className="space-y-4" data-testid="debug-log-tab">
      <div className={`${cardCls} p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
        <div>
          <p className="text-sm font-semibold text-white flex items-center gap-2">
            <FileText className="h-3.5 w-3.5 text-blue-400" strokeWidth={1.5} /> WP_DEBUG_LOG
          </p>
          <p className="text-xs text-zinc-500 mt-0.5">
            Açıldığında PHP hataları ekranda GÖSTERİLMEZ, sadece <code className="font-mono">wp-content/debug.log</code>&apos;a yazılır.
          </p>
        </div>
        <label className="flex items-center gap-2 cursor-pointer shrink-0">
          <span className="text-xs text-zinc-400">{state.debugLogEnabled ? "Açık" : "Kapalı"}</span>
          <input
            type="checkbox"
            checked={state.debugLogEnabled}
            disabled={toggling}
            onChange={(e) => toggleDebug(e.target.checked)}
            className="h-4 w-7 rounded-full border-white/20 bg-white/10 accent-blue-500 cursor-pointer disabled:opacity-50"
            data-testid="debug-log-toggle"
          />
        </label>
      </div>

      <div className={cardCls}>
        <div className="px-4 pt-4 pb-3 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <p className="text-sm font-semibold text-white">debug.log</p>
            {state.exists && <span className="text-[11px] text-zinc-500 font-mono">{formatSize(state.sizeBytes)}{state.truncated ? " (son kısım gösteriliyor)" : ""}</span>}
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-zinc-500 cursor-pointer mr-1">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="h-3.5 w-3.5 accent-blue-500 cursor-pointer"
                data-testid="debug-log-autorefresh-checkbox"
              />
              Otomatik yenile
            </label>
            <Button variant="outline" size="sm" onClick={fetchLog} className={`h-7 text-xs ${btnOutline}`} data-testid="debug-log-refresh-btn">
              <RefreshCw className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Yenile
            </Button>
            {state.exists && state.content && (
              <Button
                variant="outline" size="sm"
                onClick={() => {
                  const blob = new Blob([state.content], { type: "text/plain" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url; a.download = "debug.log"; a.click();
                  URL.revokeObjectURL(url);
                }}
                className={`h-7 text-xs ${btnOutline}`}
                data-testid="debug-log-download-btn"
              >
                <Download className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> İndir
              </Button>
            )}
            <Button
              variant="outline" size="sm" disabled={!state.exists}
              onClick={() => setConfirmClearOpen(true)}
              className="h-7 text-xs border-red-500/20 text-red-400 hover:text-red-300 hover:bg-red-500/10"
              data-testid="debug-log-clear-btn"
            >
              <Trash2 className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Temizle
            </Button>
          </div>
        </div>
        <div className="p-4">
          {!state.exists ? (
            <p className="text-sm text-zinc-600 py-8 text-center">Henüz bir debug.log dosyası yok — hata oluştuğunda burada görünecek.</p>
          ) : !state.content ? (
            <p className="text-sm text-zinc-600 py-8 text-center">Log dosyası boş.</p>
          ) : (
            <pre className="terminal-log text-[11px] max-h-[500px] overflow-y-auto whitespace-pre-wrap" data-testid="debug-log-content">
              {state.content}
            </pre>
          )}
        </div>
      </div>

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent className="bg-card border-white/10" data-testid="debug-log-clear-confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>debug.log temizlensin mi?</AlertDialogTitle>
            <AlertDialogDescription>Dosya içeriği tamamen silinecek (dosya kalır, sadece boşaltılır). Bu işlem geri alınamaz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="debug-log-clear-cancel-btn">Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={clearLog} disabled={clearing} className="bg-red-600 hover:bg-red-700" data-testid="debug-log-clear-confirm-btn">
              {clearing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Temizle
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
