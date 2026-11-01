import { db } from "@/lib/db";
import { wpSite, backup, migrationJob } from "@/lib/db/schema";
import { desc, count, eq } from "drizzle-orm";
import Link from "next/link";
import {
  Globe, Database, ArrowUpDown, Activity,
  CheckCircle2, AlertCircle, Clock, ArrowRight, Package,
} from "lucide-react";
import { ServerMetricsWidget } from "@/components/server-metrics-widget";

export default async function DashboardPage() {
  const [sites, recentBackups, recentMigrations, [{ value: totalBackupCount }]] = await Promise.all([
    db.select().from(wpSite).orderBy(desc(wpSite.createdAt)),
    db.select({
      id: backup.id,
      siteId: backup.siteId,
      siteName: wpSite.name,
      siteDomain: wpSite.domain,
      type: backup.type,
      status: backup.status,
      createdAt: backup.createdAt,
    }).from(backup).leftJoin(wpSite, eq(backup.siteId, wpSite.id)).orderBy(desc(backup.createdAt)).limit(5),
    db.select().from(migrationJob).orderBy(desc(migrationJob.createdAt)).limit(4),
    db.select({ value: count() }).from(backup),
  ]);

  const activeSites  = sites.filter((s) => s.status === "active").length;
  const errorSites   = sites.filter((s) => s.status === "error").length;
  const migratingNow = recentMigrations.filter((m) => m.status !== "completed" && m.status !== "failed").length;

  const stats = [
    {
      label: "Toplam Site",
      value: sites.length,
      sub: `${activeSites} aktif`,
      icon: Globe,
      color: "text-blue-400",
      barColor: "bg-blue-500",
      href: "/dashboard/sites",
    },
    {
      label: "Sağlıklı Site",
      value: activeSites,
      sub: errorSites > 0 ? `${errorSites} hata var` : "tümü sağlıklı",
      icon: errorSites > 0 ? AlertCircle : CheckCircle2,
      color: errorSites > 0 ? "text-red-400" : "text-emerald-400",
      barColor: errorSites > 0 ? "bg-red-500" : "bg-emerald-500",
      href: "/dashboard/sites",
    },
    {
      label: "Toplam Yedek",
      value: totalBackupCount,
      // En son yedek başarısız/devam ediyorsa "güvende" demek yanıltıcı
      sub: recentBackups.length === 0 ? "yedek alınmadı"
        : recentBackups[0].status === "completed" ? "son yedek güvende"
        : recentBackups[0].status === "failed" ? "son yedek başarısız" : "yedek alınıyor",
      icon: Database,
      color: "text-violet-400",
      barColor: "bg-violet-500",
      href: "/dashboard/backups",
    },
    {
      label: "Aktif Migration",
      value: migratingNow,
      sub: migratingNow > 0 ? "devam ediyor" : "bekleyen yok",
      icon: migratingNow > 0 ? Activity : ArrowUpDown,
      color: migratingNow > 0 ? "text-amber-400" : "text-zinc-500",
      barColor: migratingNow > 0 ? "bg-amber-500" : "bg-zinc-700",
      href: "/dashboard/migration",
    },
  ];

  const statusDot: Record<string, React.ReactElement> = {
    active:    <span className="status-dot-active" />,
    stopped:   <span className="inline-block h-2 w-2 rounded-full bg-zinc-500" />,
    migrating: <span className="inline-block h-2 w-2 rounded-full bg-blue-400" />,
    error:     <span className="inline-block h-2 w-2 rounded-full bg-red-500" />,
  };

  const statusLabel: Record<string, string> = {
    active: "Aktif", stopped: "Durduruldu", migrating: "Taşınıyor", error: "Hata",
  };
  const statusCls: Record<string, string> = {
    active: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    stopped: "text-zinc-400 bg-white/5 border-white/10",
    migrating: "text-blue-400 bg-blue-500/10 border-blue-500/20",
    error: "text-red-400 bg-red-500/10 border-red-500/20",
  };

  const now = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-8 max-w-6xl">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="overline mb-2">Kontrol Odası</p>
          <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Genel Bakış</h1>
          <p className="text-sm text-zinc-500 mt-1.5">WordPress altyapınızın anlık görünümü</p>
        </div>
        <p className="font-mono text-[10px] text-zinc-600 pb-1" suppressHydrationWarning>sync · {now}</p>
      </div>

      {/* Stat widgets — control-room grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map(({ label, value, sub, icon: Icon, color, barColor, href }) => (
          <Link key={label} href={href} data-testid={`stat-card-${label.toLowerCase().replace(/\s/g, "-")}`}>
            <div className="card-lift group relative bg-card border border-border rounded-lg p-5 overflow-hidden cursor-pointer">
              <div className={`absolute top-0 left-0 h-[2px] w-full ${barColor} opacity-70`} />
              <div className="flex items-center justify-between mb-5">
                <p className="overline !text-[10px]">{label}</p>
                <Icon className={`h-4 w-4 ${color}`} strokeWidth={1.5} />
              </div>
              <div className={`text-4xl font-bold tracking-tight font-[family-name:var(--font-heading)] ${color}`}>{value}</div>
              <p className="font-mono text-[10px] text-zinc-600 mt-1.5">{sub}</p>
            </div>
          </Link>
        ))}
      </div>

      {/* Canlı sunucu metrikleri */}
      <ServerMetricsWidget />

      <div className="grid lg:grid-cols-5 gap-6">
        {/* Sites list - wider */}
        <div className="lg:col-span-3">
          <div className="flex items-center justify-between mb-3">
            <p className="overline">WordPress Siteleri</p>
            <Link href="/dashboard/sites" className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 transition-colors">
              Tümünü gör <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {sites.length === 0 ? (
            <div className="bg-card border border-border rounded-lg flex flex-col items-center justify-center py-12 text-zinc-600">
              <Globe className="h-8 w-8 mb-3 opacity-20" strokeWidth={1} />
              <p className="text-sm">Henüz site yok</p>
              <Link href="/dashboard/sites" className="text-xs text-blue-400 mt-2">Site ekle →</Link>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              {sites.slice(0, 8).map((site, i) => (
                <Link key={site.id} href={`/dashboard/sites/${site.id}`}>
                  <div className={`flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors group ${i > 0 ? "border-t border-border/60" : ""} ${i % 2 === 1 ? "bg-white/[0.015]" : ""}`}>
                    <div className="flex items-center gap-2 shrink-0">
                      {statusDot[site.status] ?? <span className="inline-block h-2 w-2 rounded-full bg-zinc-500" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white truncate group-hover:text-blue-300 transition-colors">{site.name}</p>
                      <p className="font-mono text-[11px] text-zinc-600 truncate">{site.domain}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-zinc-600 hidden sm:block">PHP {site.phpVersion ?? "8.3"}</span>
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-sm border ${statusCls[site.status] ?? ""}`}>
                        {statusLabel[site.status] ?? site.status}
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
              {sites.length > 8 && (
                <Link href="/dashboard/sites" className="flex items-center justify-center py-3 border-t border-border/60 text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
                  +{sites.length - 8} site daha
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Right column */}
        <div className="lg:col-span-2 space-y-6">
          {/* Recent Backups */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="overline">Son Yedekler</p>
              <Link href="/dashboard/backups" className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 transition-colors">
                Tümü <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            {recentBackups.length === 0 ? (
              <div className="bg-card border border-border rounded-lg py-8 text-center text-zinc-600">
                <Database className="h-6 w-6 mb-2 mx-auto opacity-20" strokeWidth={1} />
                <p className="text-xs">Henüz yedek alınmadı</p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-lg overflow-hidden">
                {recentBackups.map((b, i) => (
                  <div key={b.id} className={`flex items-center gap-3 px-4 py-2.5 ${i > 0 ? "border-t border-border/60" : ""}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-white truncate">{b.siteName ?? (b.siteDomain ?? b.siteId)}</p>
                      <div className="flex items-center gap-1 mt-0.5">
                        <Clock className="h-2.5 w-2.5 text-zinc-600" />
                        <p className="text-[10px] text-zinc-600 font-mono">
                          {b.createdAt ? new Date(b.createdAt).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-[10px] text-zinc-600">{b.type}</span>
                      <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-sm border ${
                        b.status === "completed" ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" :
                        b.status === "failed" ? "text-red-400 bg-red-500/10 border-red-500/20" :
                        "text-amber-400 bg-amber-500/10 border-amber-500/20"
                      }`}>
                        {b.status === "completed" ? "OK" : b.status === "failed" ? "Hata" : "..."}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Migrations */}
          {recentMigrations.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <p className="overline">Son Migrasyonlar</p>
                <Link href="/dashboard/migration" className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 transition-colors">
                  Tümü <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              <div className="bg-card border border-border rounded-lg overflow-hidden">
                {recentMigrations.map((job, i) => (
                  <div key={job.id} className={`flex items-center gap-3 px-4 py-2.5 ${i > 0 ? "border-t border-border/60" : ""}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-mono font-medium text-white truncate">{job.sourceDomain}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <div className="h-1 w-16 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full bg-blue-500 rounded-full" style={{ width: `${job.progress}%` }} />
                        </div>
                        <span className="text-[10px] text-zinc-600 font-mono">{job.progress}%</span>
                      </div>
                    </div>
                    <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-sm border shrink-0 ${
                      job.status === "completed" ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" :
                      job.status === "failed" ? "text-red-400 bg-red-500/10 border-red-500/20" :
                      "text-blue-400 bg-blue-500/10 border-blue-500/20"
                    }`}>
                      {job.status === "completed" ? "Bitti" : job.status === "failed" ? "Hata" : "Devam"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quick links */}
          <div>
            <p className="overline mb-3">Hızlı Erişim</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { href: "/dashboard/sites", label: "Yeni Site", icon: Globe, color: "text-blue-400" },
                { href: "/dashboard/bulk-updates", label: "Güncelleme", icon: Package, color: "text-emerald-400" },
                { href: "/dashboard/backups", label: "Yedek Al", icon: Database, color: "text-violet-400" },
                { href: "/dashboard/monitoring", label: "İzleme", icon: Activity, color: "text-amber-400" },
              ].map(({ href, label, icon: Icon, color }) => (
                <Link key={href} href={href}>
                  <div className="card-lift bg-card border border-border rounded-lg px-3 py-2.5 flex items-center gap-2 hover:bg-accent">
                    <Icon className={`h-3.5 w-3.5 ${color} shrink-0`} strokeWidth={1.5} />
                    <span className="text-xs font-medium text-zinc-300">{label}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
