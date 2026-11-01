"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, Plus, Loader2, ShieldCheck, ShieldOff, Shield, KeyRound } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Role = "admin" | "operator" | "viewer";

interface User {
  id: string; name: string; email: string; role: Role; createdAt: string;
}

const ROLE_META: Record<Role, { label: string; icon: typeof Shield; color: string }> = {
  admin:    { label: "Admin",    icon: ShieldCheck, color: "text-red-400" },
  operator: { label: "Operator", icon: Shield,      color: "text-blue-400" },
  viewer:   { label: "Viewer",   icon: ShieldOff,   color: "text-zinc-500" },
};

export function UserSettings({ currentUserId, isAdmin }: { currentUserId: string; isAdmin: boolean }) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pwUserId, setPwUserId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "operator" as Role });
  const [newPassword, setNewPassword] = useState("");

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/users");
      if (!res.ok) throw new Error((await res.json()).error);
      setUsers(await res.json());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(fetchUsers); }, [fetchUsers]);

  async function createUser() {
    if (!form.name || !form.email || form.password.length < 8) {
      toast.error("Tüm alanlar dolu ve şifre en az 8 karakter olmalı");
      return;
    }
    setBusy("create");
    try {
      const res = await fetch("/api/users", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Kullanıcı oluşturuldu");
      setCreateOpen(false);
      setForm({ name: "", email: "", password: "", role: "operator" });
      fetchUsers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Oluşturulamadı");
    } finally {
      setBusy(null);
    }
  }

  async function changeRole(id: string, role: Role) {
    setBusy(id);
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Rol güncellendi");
      fetchUsers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Güncellenemedi");
    } finally {
      setBusy(null);
    }
  }

  async function deleteUser(id: string) {
    if (!confirm("Bu kullanıcıyı silmek istediğinize emin misiniz?")) return;
    setBusy(id);
    try {
      const res = await fetch(`/api/users/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Kullanıcı silindi");
      fetchUsers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Silinemedi");
    } finally {
      setBusy(null);
    }
  }

  async function resetPassword() {
    if (!pwUserId || newPassword.length < 8) {
      toast.error("Şifre en az 8 karakter olmalı");
      return;
    }
    setBusy(pwUserId);
    try {
      const res = await fetch(`/api/users/${pwUserId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Şifre güncellendi");
      setPwUserId(null); setNewPassword("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Güncellenemedi");
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <div className="h-64 animate-pulse bg-card border border-border rounded-lg" />;

  return (
    <div className="space-y-4" data-testid="users-tab">
      <div className="flex items-center justify-between">
        <div>
          <p className="overline mb-2">Erişim · Kullanıcılar & Roller</p>
          <h2 className="text-lg font-bold font-[family-name:var(--font-heading)]">Kullanıcılar</h2>
          <p className="text-xs text-zinc-500 mt-1">Panel erişim rollerini yönetin</p>
        </div>
        {isAdmin && (
          <Button size="sm" onClick={() => setCreateOpen(true)} className="bg-primary hover:bg-primary/90 h-8" data-testid="create-user-btn">
            <Plus className="h-3.5 w-3.5 mr-1.5" strokeWidth={1.5} /> Yeni Kullanıcı
          </Button>
        )}
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        {users.map((u, i) => {
          const meta = ROLE_META[u.role] ?? ROLE_META.operator;
          const Icon = meta.icon;
          const isSelf = u.id === currentUserId;
          return (
            <div key={u.id} className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-white/5" : ""}`} data-testid={`user-row-${u.id}`}>
              <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-primary/15 text-blue-400 text-xs font-bold font-mono">
                {u.name[0]?.toUpperCase() ?? u.email[0].toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{u.name}{isSelf && <span className="ml-2 text-[10px] text-zinc-500">(siz)</span>}</p>
                <p className="font-mono text-[11px] text-zinc-500 truncate">{u.email}</p>
              </div>
              <div className={`flex items-center gap-1.5 text-xs ${meta.color} shrink-0`}>
                <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                {isAdmin && !isSelf ? (
                  <Select value={u.role} onValueChange={(v) => changeRole(u.id, v as Role)} disabled={busy === u.id}>
                    <SelectTrigger className="h-7 text-xs w-28 bg-transparent border-white/10" data-testid={`role-select-${u.id}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-accent border-white/10">
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="operator">Operator</SelectItem>
                      <SelectItem value="viewer">Viewer</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <span>{meta.label}</span>
                )}
              </div>
              {isAdmin && (
                <>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-500 hover:text-blue-400" onClick={() => { setPwUserId(u.id); setNewPassword(""); }} title="Şifre Değiştir">
                    <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Button>
                  {!isSelf && (
                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-zinc-600 hover:text-red-400" onClick={() => deleteUser(u.id)} disabled={busy === u.id} data-testid={`delete-user-${u.id}`}>
                      {busy === u.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />}
                    </Button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Yeni Kullanıcı</DialogTitle>
            <DialogDescription className="text-zinc-500">Panel erişim rolüyle birlikte hesap oluştur</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Ad Soyad</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="bg-white/5 border-white/10" data-testid="new-user-name" />
            </div>
            <div>
              <Label className="text-[10px] uppercase tracking-wider text-zinc-500">E-posta</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="bg-white/5 border-white/10 font-mono text-xs" data-testid="new-user-email" />
            </div>
            <div>
              <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Şifre (min 8)</Label>
              <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="bg-white/5 border-white/10 font-mono text-xs" data-testid="new-user-password" />
            </div>
            <div>
              <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Rol</Label>
              <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as Role })}>
                <SelectTrigger className="bg-white/5 border-white/10" data-testid="new-user-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-accent border-white/10">
                  <SelectItem value="admin">Admin — tüm yetkiler</SelectItem>
                  <SelectItem value="operator">Operator — site & içerik yönetimi</SelectItem>
                  <SelectItem value="viewer">Viewer — sadece okuma</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="border-white/10 bg-transparent">İptal</Button>
            <Button onClick={createUser} disabled={busy === "create"} className="bg-primary hover:bg-primary/90" data-testid="create-user-submit">
              {busy === "create" && <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />}
              Oluştur
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pwUserId} onOpenChange={(o) => !o && setPwUserId(null)}>
        <DialogContent className="bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Şifre Değiştir</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-[10px] uppercase tracking-wider text-zinc-500">Yeni Şifre (min 8)</Label>
            <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="bg-white/5 border-white/10 font-mono text-xs" data-testid="reset-password-input" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwUserId(null)} className="border-white/10 bg-transparent">İptal</Button>
            <Button onClick={resetPassword} disabled={busy === pwUserId} className="bg-primary hover:bg-primary/90" data-testid="reset-password-submit">Değiştir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
