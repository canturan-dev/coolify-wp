"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "@/lib/auth-client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Zap, Loader2, Eye, EyeOff, Lock } from "lucide-react";

const STATUS_ROWS = [
  { name: "openlitespeed", desc: "web sunucusu" },
  { name: "mysql", desc: "veritabanı" },
  { name: "redis", desc: "önbellek" },
  { name: "phpmyadmin", desc: "db arayüzü" },
];

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      // better-auth hatalı girişte throw etmez, { error } döner
      const { error } = await signIn.email({ email, password });
      if (error) {
        toast.error(error.status === 429 && error.message ? error.message : "E-posta veya şifre hatalı");
        return;
      }
      router.push("/dashboard");
    } catch {
      toast.error("E-posta veya şifre hatalı");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex bg-background">
      {/* ── Sol panel: control-room vitrini (yalnızca lg+) ── */}
      <div
        className="relative hidden lg:flex flex-1 flex-col justify-between overflow-hidden p-12 bg-cover bg-center"
        style={{
          backgroundImage:
            "linear-gradient(hsl(240 10% 4% / 0.88), hsl(240 10% 4% / 0.94)), url('https://images.pexels.com/photos/10325707/pexels-photo-10325707.png?auto=compress&cs=tinysrgb&dpr=2&h=900&w=1400')",
        }}
      >
        <div className="absolute inset-0 bg-grid pointer-events-none" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-primary">
            <Zap className="h-4.5 w-4.5 text-white" strokeWidth={2} />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight font-[family-name:var(--font-heading)]">COOLWP</p>
            <p className="overline !text-[9px]">Control Panel</p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <p className="overline mb-4 text-blue-400">WordPress Hosting · OpenLiteSpeed</p>
          <h1 className="text-4xl xl:text-5xl font-bold tracking-tight leading-[1.05] font-[family-name:var(--font-heading)]">
            Tüm WordPress altyapınız.
            <br />
            <span className="text-zinc-500">Tek kontrol odası.</span>
          </h1>
          <p className="text-sm text-zinc-400 mt-5 leading-relaxed max-w-md">
            Site kurulumu, Plesk taşıma, dosya &amp; veritabanı yönetimi, yedekleme ve
            servis kontrolü — hepsi paylaşımlı container üzerinde, tek panelden.
          </p>
        </div>

        {/* Dekoratif terminal durum bloğu */}
        <div className="relative terminal-log max-w-sm select-none" aria-hidden>
          <p className="text-zinc-500 mb-1.5">$ coolwp status --all</p>
          {STATUS_ROWS.map((s) => (
            <p key={s.name} className="flex items-center gap-2">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="text-emerald-400">{s.name}</span>
              <span className="text-zinc-600">· {s.desc} · running</span>
            </p>
          ))}
        </div>
      </div>

      {/* ── Sağ panel: giriş formu ── */}
      <div className="relative flex w-full lg:w-[460px] xl:w-[520px] shrink-0 items-center justify-center border-l border-border p-6 sm:p-12">
        <div className="w-full max-w-[360px]">
          {/* Mobilde logo */}
          <div className="flex lg:hidden items-center gap-3 mb-10">
            <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-primary">
              <Zap className="h-4.5 w-4.5 text-white" strokeWidth={2} />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight font-[family-name:var(--font-heading)]">COOLWP</p>
              <p className="overline !text-[9px]">Control Panel</p>
            </div>
          </div>

          <div className="mb-8">
            <p className="overline mb-2 flex items-center gap-1.5">
              <Lock className="h-3 w-3" strokeWidth={1.5} /> Yetkili Girişi
            </p>
            <h2 className="text-2xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Panele giriş yapın</h2>
            <p className="text-sm text-zinc-500 mt-1.5">Sunucularınızı yönetmek için kimliğinizi doğrulayın.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email" className="overline !text-[10px]">E-posta</Label>
              <Input
                id="email"
                type="email"
                data-testid="login-email-input"
                placeholder="admin@sirket.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                className="bg-white/5 border-border focus:border-primary/60 h-10 text-sm font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password" className="overline !text-[10px]">Şifre</Label>
              <div className="relative">
                <Input
                  id="password"
                  data-testid="login-password-input"
                  type={showPass ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="bg-white/5 border-border focus:border-primary/60 h-10 text-sm pr-10 font-mono"
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors"
                  onClick={() => setShowPass((v) => !v)}
                  data-testid="login-password-toggle"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              data-testid="login-submit-btn"
              disabled={loading}
              className="w-full h-10 bg-primary hover:bg-primary/90 text-white font-semibold text-sm mt-2 rounded-sm"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Giriş yapılıyor...
                </>
              ) : (
                "Giriş Yap →"
              )}
            </Button>
          </form>

          <p className="font-mono text-[10px] text-zinc-600 mt-10">
            coolwp · shared-ols stack · coolify
          </p>
        </div>
      </div>
    </div>
  );
}
