"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { Loader2, ShieldCheck } from "lucide-react";

export default function SetupPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "" });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (form.password.length < 8) {
      toast.error("Şifre en az 8 karakter olmalıdır.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Kullanıcı oluşturulamadı");
        return;
      }
      toast.success("Admin kullanıcısı oluşturuldu! Giriş yapılıyor...");
      await authClient.signIn.email({ email: form.email, password: form.password });
      router.push("/dashboard");
    } catch {
      toast.error("Bir hata oluştu");
    } finally {
      setLoading(false);
    }
  }

  const labelCls = "text-[11px] text-zinc-500 uppercase tracking-wider";
  const inputCls = "bg-white/5 border-white/10 h-10 text-sm focus:border-blue-500/50 text-white placeholder:text-zinc-600";

  return (
    <div className="min-h-screen flex items-center justify-center bg-card">
      {/* Arka plan ızgarası */}
      <div className="fixed inset-0 bg-[linear-gradient(rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:64px_64px] pointer-events-none" />

      <div className="relative w-full max-w-sm mx-4">
        {/* Logo / Başlık */}
        <div className="text-center mb-8">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/20 border border-blue-500/30 mb-4">
            <ShieldCheck className="h-6 w-6 text-blue-400" strokeWidth={1.5} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">CoolWP Panel</h1>
          <p className="text-sm text-zinc-500 mt-1">İlk admin hesabını oluştur</p>
        </div>

        {/* Form kartı */}
        <div className="bg-card border border-border rounded-xl p-6 shadow-2xl">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name" className={labelCls}>Ad Soyad</Label>
              <Input
                id="name"
                className={inputCls}
                placeholder="Adınız"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                data-testid="setup-name-input"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email" className={labelCls}>E-posta</Label>
              <Input
                id="email"
                type="email"
                className={inputCls}
                placeholder="admin@ornek.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
                data-testid="setup-email-input"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password" className={labelCls}>Şifre</Label>
              <Input
                id="password"
                type="password"
                className={inputCls}
                placeholder="En az 8 karakter"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                minLength={8}
                data-testid="setup-password-input"
              />
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-primary hover:bg-primary/90 text-white font-medium h-10 mt-2"
              data-testid="setup-submit-btn"
            >
              {loading
                ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Oluşturuluyor...</>
                : "Admin Hesabı Oluştur"}
            </Button>
          </form>
        </div>

        <p className="text-center text-[11px] text-zinc-600 mt-6">
          Bu sayfa yalnızca ilk kurulumda görünür
        </p>
      </div>
    </div>
  );
}
