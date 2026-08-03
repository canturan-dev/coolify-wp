"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/lib/auth-client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  LayoutDashboard,
  Globe,
  ArrowUpDown,
  Database,
  Settings,
  LogOut,
  Zap,
  Activity,
  Menu,
  X,
  Server,
  Package,
  History,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useState } from "react";

const navSections = [
  {
    title: "Operasyon",
    items: [
      { href: "/dashboard", label: "Genel Bakış", icon: LayoutDashboard },
      { href: "/dashboard/sites", label: "WordPress Siteleri", icon: Globe },
      { href: "/dashboard/services", label: "Servisler", icon: Server },
      { href: "/dashboard/monitoring", label: "Site İzleme", icon: Activity },
    ],
  },
  {
    title: "Bakım",
    items: [
      { href: "/dashboard/bulk-updates", label: "Toplu Güncelleme", icon: Package },
      { href: "/dashboard/backups", label: "Yedekler", icon: Database },
      { href: "/dashboard/migration", label: "Plesk Migration", icon: ArrowUpDown },
    ],
  },
  {
    title: "Sistem",
    items: [
      { href: "/dashboard/activity", label: "Aktivite Kaydı", icon: History },
      { href: "/dashboard/security", label: "Güvenlik", icon: ShieldAlert },
      { href: "/dashboard/settings", label: "Ayarlar", icon: Settings },
    ],
  },
];

const allNav = navSections.flatMap((s) => s.items);

interface Props {
  user: { name?: string | null; email: string; image?: string | null };
}

function NavItems({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
      {navSections.map((section) => (
        <div key={section.title}>
          <p className="overline !text-[9px] px-3 mb-1.5">{section.title}</p>
          <div className="space-y-0.5">
            {section.items.map(({ href, label, icon: Icon }) => {
              const isActive = pathname === href || (href !== "/dashboard" && pathname.startsWith(href));
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={onNavigate}
                  data-testid={`nav-${href.replace("/dashboard", "").replace("/", "") || "overview"}`}
                  className={cn(
                    "group flex items-center gap-3 rounded-sm px-3 py-2 text-[13px] font-medium transition-colors duration-150 border-l-2",
                    isActive
                      ? "bg-primary/10 text-blue-400 border-primary"
                      : "text-zinc-400 hover:text-white hover:bg-white/5 border-transparent"
                  )}
                >
                  <Icon
                    strokeWidth={1.5}
                    className={cn(
                      "h-4 w-4 shrink-0 transition-colors",
                      isActive ? "text-blue-400" : "text-zinc-500 group-hover:text-zinc-300"
                    )}
                  />
                  {label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function Logo() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-primary">
        <Zap className="h-4 w-4 text-white" strokeWidth={2} />
      </div>
      <div>
        <p className="text-sm font-bold tracking-tight font-[family-name:var(--font-heading)] leading-none">COOLWP</p>
        <p className="font-mono text-[9px] text-zinc-500 mt-1 leading-none">shared-ols · coolify</p>
      </div>
    </div>
  );
}

function UserFooter({ user, onSignOut }: { user: Props["user"]; onSignOut: () => void }) {
  return (
    <div className="p-3 border-t border-border">
      <div className="flex items-center gap-2.5 px-2 py-2 mb-1">
        <div className="flex h-7 w-7 items-center justify-center rounded-sm bg-primary/15 text-blue-400 text-xs font-bold shrink-0 font-mono">
          {user.name?.[0]?.toUpperCase() ?? user.email[0].toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium truncate">{user.name ?? "Admin"}</p>
          <p className="font-mono text-[10px] text-zinc-500 truncate">{user.email}</p>
        </div>
      </div>
      <button
        onClick={onSignOut}
        data-testid="signout-btn"
        className="w-full flex items-center gap-2.5 rounded-sm px-3 py-1.5 text-xs text-zinc-500 hover:text-white hover:bg-white/5 transition-colors"
      >
        <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
        Çıkış Yap
      </button>
    </div>
  );
}

export function MobileHeader({ user }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function handleSignOut() {
    await signOut();
    toast.success("Çıkış yapıldı");
    router.push("/login");
  }

  const currentPage = allNav.find((n) => n.href === pathname || (n.href !== "/dashboard" && pathname.startsWith(n.href)));

  return (
    <div className="sticky top-0 z-50 flex h-14 items-center gap-3 border-b border-border bg-background/85 backdrop-blur-xl px-4 md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          data-testid="mobile-menu-btn"
          className="flex h-8 w-8 items-center justify-center rounded-sm text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
        >
          <Menu className="h-5 w-5" strokeWidth={1.5} />
        </SheetTrigger>
        <SheetContent side="left" className="w-64 p-0 bg-background border-r border-border">
          <div className="h-14 flex items-center px-5 border-b border-border">
            <Logo />
            <button
              onClick={() => setOpen(false)}
              className="ml-auto h-7 w-7 flex items-center justify-center rounded-sm text-zinc-500 hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <NavItems pathname={pathname} onNavigate={() => setOpen(false)} />
          <UserFooter user={user} onSignOut={handleSignOut} />
        </SheetContent>
      </Sheet>

      <div className="flex items-center gap-2">
        {currentPage && <currentPage.icon className="h-4 w-4 text-zinc-400" strokeWidth={1.5} />}
        <span className="text-sm font-medium">{currentPage?.label ?? "Dashboard"}</span>
      </div>

      <div className="ml-auto flex h-7 w-7 items-center justify-center rounded-sm bg-primary/15 text-blue-400 text-xs font-bold font-mono">
        {user.name?.[0]?.toUpperCase() ?? user.email[0].toUpperCase()}
      </div>
    </div>
  );
}

export default function DashboardNav({ user }: Props) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleSignOut() {
    await signOut();
    toast.success("Çıkış yapıldı");
    router.push("/login");
  }

  return (
    <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-border bg-background">
      <div className="h-16 flex items-center px-5 border-b border-border">
        <Logo />
      </div>
      <NavItems pathname={pathname} />
      <UserFooter user={user} onSignOut={handleSignOut} />
    </aside>
  );
}
