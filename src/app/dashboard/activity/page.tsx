"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Activity as ActivityIcon,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Globe,
  User as UserIcon,
  Server,
  Database as DatabaseIcon,
  Settings as SettingsIcon,
  ArrowUpDown,
  FileArchive,
  ChevronDown,
} from "lucide-react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";

interface ActivityEntry {
  id: string;
  userId: string | null;
  userEmail: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  status: "success" | "failed";
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
}

const cardCls = "bg-card border border-border rounded-lg";

function iconFor(type: string | null, action: string) {
  if (type === "site") return Globe;
  if (type === "service") return Server;
  if (type === "backup") return FileArchive;
  if (type === "user") return UserIcon;
  if (type === "setting") return SettingsIcon;
  if (action.startsWith("migration")) return ArrowUpDown;
  if (action.startsWith("db") || action.startsWith("database")) return DatabaseIcon;
  return ActivityIcon;
}

function actionLabel(a: string): string {
  const map: Record<string, string> = {
    "site.create": "Site oluşturuldu",
    "site.delete": "Site silindi",
    "site.update": "Site güncellendi",
    "site.domain.change": "Domain değiştirildi",
    "service.restart": "Servis yeniden başlatıldı",
    "user.create": "Kullanıcı oluşturuldu",
    "user.delete": "Kullanıcı silindi",
    "user.role.update": "Kullanıcı rolü güncellendi",
    "user.password.reset": "Şifre sıfırlandı",
    "notification.update": "Bildirim ayarları değiştirildi",
    "backup.create": "Yedek alındı",
    "backup.delete": "Yedek silindi",
    "bulk.update.core": "Toplu WordPress core güncellendi",
    "bulk.update.plugins": "Toplu eklenti güncellendi",
    "bulk.update.themes": "Toplu tema güncellendi",
    "bulk.update.all": "Toplu güncelleme (tümü)",
  };
  return map[a] ?? a;
}

/** Art arda (60sn içinde) aynı aksiyon+durumdaki kayıtları tek satırda
 * gruplar — "10x Yedek silindi" gibi kalabalığı önler, tıklayınca hepsi açılır. */
interface ActivityGroup {
  key: string;
  action: string;
  status: "success" | "failed";
  targetType: string | null;
  entries: ActivityEntry[];
}
function groupActivity(rows: ActivityEntry[]): ActivityGroup[] {
  const groups: ActivityGroup[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    const lastEntry = last?.entries[last.entries.length - 1];
    const withinWindow = lastEntry
      ? Math.abs(new Date(lastEntry.createdAt).getTime() - new Date(r.createdAt).getTime()) <= 60000
      : false;
    if (last && last.action === r.action && last.status === r.status && withinWindow) {
      last.entries.push(r);
    } else {
      groups.push({ key: r.id, action: r.action, status: r.status, targetType: r.targetType, entries: [r] });
    }
  }
  return groups;
}

export default function ActivityPage() {
  const [rows, setRows] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "success" | "failed">("all");
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/activity?limit=200");
      if (!res.ok) throw new Error((await res.json()).error);
      setRows(await res.json());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(fetchData); }, [fetchData]);

  const filtered = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const successCount = rows.filter((r) => r.status === "success").length;
  const failedCount = rows.filter((r) => r.status === "failed").length;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="overline mb-2">Denetim · Kullanıcı Aktivitesi</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Aktivite Kaydı</h1>
          <p className="text-sm text-zinc-500 mt-1.5">Panelde yapılan tüm yazma işlemleri</p>
        </div>
        <div className="flex gap-2">
          <Select value={filter} onValueChange={(v) => setFilter((v as typeof filter) ?? "all")}>
            <SelectTrigger className="h-8 text-xs w-36 bg-card border-border" data-testid="activity-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-accent border-white/10">
              <SelectItem value="all">Tümü</SelectItem>
              <SelectItem value="success">Başarılı</SelectItem>
              <SelectItem value="failed">Başarısız</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="ghost" size="sm" onClick={fetchData} disabled={loading} className="h-8 w-8 p-0 text-zinc-500 hover:text-white hover:bg-white/5" data-testid="activity-refresh">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className={`${cardCls} border-blue-500/20 bg-blue-500/5 p-5`}>
          <div className="text-2xl font-bold text-blue-400">{rows.length}</div>
          <p className="text-xs text-zinc-500 mt-0.5">Toplam kayıt</p>
        </div>
        <div className={`${cardCls} border-emerald-500/20 bg-emerald-500/5 p-5`}>
          <div className="text-2xl font-bold text-emerald-400">{successCount}</div>
          <p className="text-xs text-zinc-500 mt-0.5">Başarılı</p>
        </div>
        <div className={`${cardCls} ${failedCount > 0 ? "border-red-500/20 bg-red-500/5" : "border-border"} p-5`}>
          <div className={`text-2xl font-bold ${failedCount > 0 ? "text-red-400" : "text-zinc-600"}`}>{failedCount}</div>
          <p className="text-xs text-zinc-500 mt-0.5">Başarısız</p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => <div key={i} className="h-14 animate-pulse bg-card rounded-lg" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className={`${cardCls} flex flex-col items-center justify-center py-16 text-zinc-600`}>
          <ActivityIcon className="h-10 w-10 mb-4 opacity-20" strokeWidth={1} />
          <p className="text-sm">Kayıt bulunamadı</p>
        </div>
      ) : (
        <div className={`${cardCls} overflow-hidden`} data-testid="activity-list">
          {groupActivity(filtered).map((g, i) => {
            const r = g.entries[0];
            const Icon = iconFor(g.targetType, g.action);
            const isGroup = g.entries.length > 1;
            const isOpen = openGroup === g.key;
            const rowCls = `flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors ${i > 0 ? "border-t border-white/5" : ""} ${isGroup ? "cursor-pointer" : ""}`;
            const rowContent = (
              <>
                <div className={`flex h-8 w-8 items-center justify-center rounded-sm shrink-0 ${g.status === "failed" ? "bg-red-500/10 text-red-400" : "bg-primary/10 text-blue-400"}`}>
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-medium text-white">{actionLabel(g.action)}</p>
                    {g.status === "failed"
                      ? <XCircle className="h-3 w-3 text-red-400" />
                      : <CheckCircle2 className="h-3 w-3 text-emerald-500/70" />}
                    {isGroup ? (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300" data-testid={`activity-group-count-${g.key}`}>
                        ×{g.entries.length}
                      </span>
                    ) : (
                      r.targetLabel && <span className="font-mono text-[11px] text-zinc-500 truncate">{r.targetLabel}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 mt-0.5 font-mono text-[10px] text-zinc-600 flex-wrap">
                    <span>{r.userEmail ?? "sistem"}</span>
                    {r.ipAddress && <span>· {r.ipAddress}</span>}
                    <span>
                      · {isGroup
                        ? `${new Date(g.entries[g.entries.length - 1].createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} – ${new Date(r.createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                        : new Date(r.createdAt).toLocaleString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </span>
                  </div>
                  {!isGroup && r.details && <p className="text-[11px] text-zinc-500 mt-1 truncate" title={r.details}>{r.details}</p>}
                </div>
                {isGroup && (
                  <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 shrink-0 mt-1 transition-transform ${isOpen ? "rotate-180" : ""}`} strokeWidth={1.5} />
                )}
              </>
            );
            if (!isGroup) {
              return (
                <div key={g.key} className={rowCls} data-testid={`activity-row-${g.key}`}>
                  {rowContent}
                </div>
              );
            }
            return (
              <Collapsible key={g.key} open={isOpen} onOpenChange={(o) => setOpenGroup(o ? g.key : null)}>
                <CollapsibleTrigger render={<div className={rowCls} data-testid={`activity-row-${g.key}`} />}>
                  {rowContent}
                </CollapsibleTrigger>
                <CollapsibleContent data-testid={`activity-group-detail-${g.key}`}>
                  <div className="bg-black/20 border-t border-white/5">
                    {g.entries.map((e) => (
                      <div key={e.id} className="flex items-center gap-3 pl-14 pr-4 py-2 border-t border-white/5 first:border-t-0">
                        <span className="font-mono text-[11px] text-zinc-500 truncate flex-1">{e.targetLabel ?? "—"}</span>
                        <span className="font-mono text-[10px] text-zinc-600">
                          {new Date(e.createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </span>
                      </div>
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </div>
      )}
    </div>
  );
}
