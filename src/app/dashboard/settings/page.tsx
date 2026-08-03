"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserSettings } from "@/components/user-settings";
import { NotificationSettings } from "@/components/notification-settings";
import {
  ServerIcon, Cloud, Users, ShieldCheck,
  Eye, EyeOff, Loader2, CheckCircle2, XCircle, FlaskConical,
  Save, Plus, Trash2, Key, UserPlus, RefreshCw, ExternalLink,
  Terminal, Boxes, Bell, Globe,
} from "lucide-react";

/* ─── Types ─────────────────────────────────────────────── */
interface Config {
  coolifyApiUrl: string; coolifyApiToken: string;
  sshHost: string; sshPort: string; sshUser: string; sshPassword: string; sshPrivateKey: string;
  mysqlContainer: string; mysqlRootPassword: string; mysqlUser: string; mysqlPassword: string;
  redisHost: string; redisPort: string; redisUsername: string; redisPassword: string;
  domscanApiKey: string;
}
interface UserRow { id: string; name: string; email: string; emailVerified: boolean; createdAt: string; }

/* ─── Small helpers ──────────────────────────────────────── */
const cardCls = "bg-card border border-border rounded-lg";
const inputCls = "bg-white/5 border-white/10 h-9 text-sm";
const labelCls = "text-[11px] text-zinc-500 uppercase tracking-wider";

function SectionHeader({ icon: Icon, title, sub }: { icon: React.ElementType; title: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/5 border border-border">
        <Icon className="h-4 w-4 text-zinc-400" strokeWidth={1.5} />
      </div>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        {sub && <p className="text-[11px] text-zinc-500 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

function SecretInput({ value, onChange, placeholder, id, disabled }: {
  value: string; onChange: (v: string) => void; placeholder?: string; id?: string; disabled?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id} type={show ? "text" : "password"} value={value}
        onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        disabled={disabled} className={`${inputCls} pr-10 font-mono text-xs`}
      />
      <button type="button" onClick={() => setShow((v) => !v)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors">
        {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

function TestResult({ result }: { result: { ok: boolean; error?: string; version?: string } | null }) {
  if (!result) return null;
  return result.ok ? (
    <div className="flex items-center gap-1.5 text-xs text-emerald-400 mt-2">
      <CheckCircle2 className="h-3.5 w-3.5" /> Bağlantı başarılı{result.version ? ` · v${result.version}` : ""}
    </div>
  ) : (
    <div className="flex items-start gap-1.5 text-xs text-red-400 mt-2">
      <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
      <span>{result.error ?? "Bağlantı başarısız"}</span>
    </div>
  );
}

/** "Bağlı" / "Bağlı Değil" durum rozeti — HostingStackTab'daki yeşil/amber kutu
 * pattern'iyle aynı, kullanıcının sekmenin boş mu yoksa gerçekten yapılandırılmamış
 * mı olduğunu her zaman net görmesi için (Coolify/SSH sekmeleri artık bunu gösteriyor). */
function ConfiguredStatus({ configured, connectedLabel = "Yapılandırıldı" }: { configured: boolean; connectedLabel?: string }) {
  return configured ? (
    <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 mb-1">
      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" strokeWidth={1.5} />
      <p className="text-sm font-medium text-emerald-300">{connectedLabel}</p>
    </div>
  ) : (
    <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/20 bg-amber-500/5 px-4 py-3 mb-1">
      <XCircle className="h-4 w-4 text-amber-400 shrink-0" strokeWidth={1.5} />
      <p className="text-sm font-medium text-amber-300">Yapılandırılmadı</p>
    </div>
  );
}

/* ─── Main Page ──────────────────────────────────────────── */
export default function SettingsPage() {
  const [config, setConfig] = useState<Config>({
    coolifyApiUrl: "", coolifyApiToken: "",
    sshHost: "", sshPort: "22", sshUser: "root", sshPassword: "", sshPrivateKey: "",
    mysqlContainer: "", mysqlRootPassword: "", mysqlUser: "", mysqlPassword: "",
    redisHost: "", redisPort: "6379", redisUsername: "", redisPassword: "",
    domscanApiKey: "",
  });
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; error?: string; version?: string } | null>>({});
  const [testing, setTesting] = useState<string | null>(null);

  /* Users */
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [newUserOpen, setNewUserOpen] = useState(false);
  const [newUser, setNewUser] = useState({ name: "", email: "", password: "" });
  const [creatingUser, setCreatingUser] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  /* Change password */
  const [changePassOpen, setChangePassOpen] = useState(false);
  const [changePassTarget, setChangePassTarget] = useState<UserRow | null>(null);
  const [newPass, setNewPass] = useState("");
  const [changingPass, setChangingPass] = useState(false);

  /* Google Drive */
  const [driveStatus, setDriveStatus] = useState<{ configured: boolean; email?: string | null; source?: string | null } | null>(null);
  /* DomScan (Domain Takibi) */
  const [domscanStatus, setDomscanStatus] = useState<{ connected: boolean; checkedAt?: string | null; error?: string | null } | null>(null);

  const set = (key: keyof Config) => (e: React.ChangeEvent<HTMLInputElement> | string) =>
    setConfig((prev) => ({ ...prev, [key]: typeof e === "string" ? e : e.target.value }));

  const fetchConfig = useCallback(async () => {
    setLoadingConfig(true);
    try {
      const res = await fetch("/api/settings/config");
      if (!res.ok) throw new Error();
      setConfig(await res.json());
    } catch { toast.error("Ayarlar yüklenemedi"); }
    finally { setLoadingConfig(false); }
  }, []);

  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const res = await fetch("/api/users");
      if (!res.ok) throw new Error();
      setUsers(await res.json());
    } catch { toast.error("Kullanıcılar yüklenemedi"); }
    finally { setLoadingUsers(false); }
  }, []);

  const fetchDriveStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/settings");
      if (!res.ok) return;
      const d = await res.json() as { driveConfigured?: boolean; driveEmail?: string; driveSource?: string; domscanConnected?: boolean; domscanCheckedAt?: string | null; domscanError?: string | null };
      setDriveStatus({ configured: d.driveConfigured ?? false, email: d.driveEmail, source: d.driveSource });
      setDomscanStatus({ connected: d.domscanConnected ?? false, checkedAt: d.domscanCheckedAt, error: d.domscanError });
    } catch {}
  }, []);

  useEffect(() => { fetchConfig(); fetchUsers(); fetchDriveStatus(); }, [fetchConfig, fetchUsers, fetchDriveStatus]);

  async function saveSection(section: string, keys: (keyof Config)[]) {
    setSavingSection(section);
    try {
      const updates: Partial<Config> = {};
      for (const k of keys) {
        (updates as Record<string, string>)[k] = config[k] ?? "";
      }
      const res = await fetch("/api/settings/config", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Ayarlar kaydedildi");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Kayıt başarısız"); }
    finally { setSavingSection(null); }
  }

  async function testConnection(action: string, payload: Partial<Config>) {
    setTesting(action);
    setTestResult((prev) => ({ ...prev, [action]: null }));
    try {
      const res = await fetch("/api/settings/config", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json() as Record<string, unknown>;
      setTestResult((prev) => ({ ...prev, [action]: data as { ok: boolean; error?: string; version?: string } }));
      // DomScan test sonucu backend'de kalıcı olarak kaydediliyor — rozeti anında güncelle
      if (action === "test-domscan") fetchDriveStatus();
    } catch { setTestResult((prev) => ({ ...prev, [action]: { ok: false, error: "İstek başarısız" } })); }
    finally { setTesting(null); }
  }

  async function createUser() {
    if (!newUser.name || !newUser.email || newUser.password.length < 8) {
      toast.error("Tüm alanları doldurun. Şifre en az 8 karakter olmalı."); return;
    }
    setCreatingUser(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(newUser),
      });
      const d = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(d.error);
      toast.success("Kullanıcı oluşturuldu");
      setNewUserOpen(false); setNewUser({ name: "", email: "", password: "" }); fetchUsers();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Hata"); }
    finally { setCreatingUser(false); }
  }

  async function deleteUser(id: string, name: string) {
    if (!confirm(`"${name}" kullanıcısını silmek istediğinizden emin misiniz?`)) return;
    setDeletingUserId(id);
    try {
      const res = await fetch(`/api/users/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Kullanıcı silindi"); fetchUsers();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Silinemedi"); }
    finally { setDeletingUserId(null); }
  }

  async function changePassword() {
    if (!changePassTarget || newPass.length < 8) { toast.error("Şifre en az 8 karakter olmalı"); return; }
    setChangingPass(true);
    try {
      const res = await fetch(`/api/users/${changePassTarget.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: newPass }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Şifre güncellendi");
      setChangePassOpen(false); setNewPass("");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Hata"); }
    finally { setChangingPass(false); }
  }

  const SaveBtn = ({ section, keys }: { section: string; keys: (keyof Config)[] }) => (
    <Button size="sm" onClick={() => saveSection(section, keys)} disabled={savingSection === section}
      className="h-8 text-xs bg-primary hover:bg-primary/90 text-white gap-1.5">
      {savingSection === section ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" strokeWidth={1.5} />}
      Kaydet
    </Button>
  );

  const TestBtn = ({ action, payload, label = "Test" }: { action: string; payload: Partial<Config>; label?: string }) => (
    <Button variant="outline" size="sm" onClick={() => testConnection(action, payload)} disabled={testing === action}
      className="h-8 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 gap-1.5">
      {testing === action ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.5} />}
      {label}
    </Button>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <p className="overline mb-2">Sistem Yapılandırması</p>
        <h1 className="text-3xl font-bold tracking-tight font-[family-name:var(--font-heading)]">Ayarlar</h1>
        <p className="text-sm text-zinc-500 mt-1.5">Tüm bağlantı ve sistem yapılandırmaları</p>
      </div>

      {/* Kenar çubuğu navigasyonu — Site Detay sayfasıyla (Faz 27) aynı
          kategorili pattern. Önceki 8 sekmelik yatay bar dar sayfa genişliğinde
          (max-w-3xl) taşıyor ve zar zor görülen bir kaydırma çubuğuna
          sıkışıyordu; kategorilere ayrılmış dikey liste hem taşmayı önlüyor
          hem de "hangi ayar nerede" sorusunu netleştiriyor. */}
      <Tabs defaultValue="coolify" orientation="vertical" className="flex-col sm:flex-row items-start gap-6">
        <TabsList className="w-full sm:w-56 shrink-0 h-fit flex-col items-stretch bg-transparent p-0 gap-0.5" data-testid="settings-nav-sidebar">
          <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">Bağlantılar</p>
          <TabsTrigger value="coolify" className="justify-start gap-2"><ServerIcon className="h-3.5 w-3.5" strokeWidth={1.5} />Coolify</TabsTrigger>
          <TabsTrigger value="ssh" className="justify-start gap-2"><Terminal className="h-3.5 w-3.5" strokeWidth={1.5} />SSH</TabsTrigger>
          <TabsTrigger value="drive" className="justify-start gap-2"><Cloud className="h-3.5 w-3.5" strokeWidth={1.5} />Google Drive</TabsTrigger>
          <TabsTrigger value="domscan" className="justify-start gap-2"><Globe className="h-3.5 w-3.5" strokeWidth={1.5} />Domain Takibi</TabsTrigger>

          <p className="px-2.5 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">Sunucu</p>
          <TabsTrigger value="hosting-stack" className="justify-start gap-2"><Boxes className="h-3.5 w-3.5" strokeWidth={1.5} />Paylaşımlı Hosting</TabsTrigger>

          <p className="px-2.5 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">Yönetim</p>
          <TabsTrigger value="users" className="justify-start gap-2"><Users className="h-3.5 w-3.5" strokeWidth={1.5} />Kullanıcılar</TabsTrigger>
          <TabsTrigger value="notifications" className="justify-start gap-2"><Bell className="h-3.5 w-3.5" strokeWidth={1.5} />Bildirimler</TabsTrigger>
          <TabsTrigger value="security" className="justify-start gap-2"><ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />Güvenlik</TabsTrigger>
        </TabsList>

        <div className="flex-1 min-w-0 w-full">
        {/* ── Coolify ── */}
        <TabsContent value="coolify">
          <div className={cardCls}>
            <SectionHeader icon={ServerIcon} title="Coolify Bağlantısı" sub="API URL ve token ile Coolify'a erişin — yeni site oluştururken domain routing ve phpMyAdmin domain atama için gerekli" />
            <div className="p-5 space-y-4">
              {loadingConfig ? <div className="h-32 animate-pulse bg-white/5 rounded-lg" /> : (
                <>
                  <ConfiguredStatus configured={!!config.coolifyApiUrl && !!config.coolifyApiToken} connectedLabel="Bağlı" />
                  <div className="space-y-1.5">
                    <Label className={labelCls}>Coolify API URL</Label>
                    <Input value={config.coolifyApiUrl} onChange={set("coolifyApiUrl")} placeholder="https://coolify.example.com" className={inputCls} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={labelCls}>API Token</Label>
                    <SecretInput value={config.coolifyApiToken} onChange={(v) => setConfig((p) => ({ ...p, coolifyApiToken: v }))} placeholder="2|xxxxxxxxxxxxx" />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <SaveBtn section="coolify" keys={["coolifyApiUrl", "coolifyApiToken"]} />
                    <TestBtn action="test-coolify" payload={{ coolifyApiUrl: config.coolifyApiUrl, coolifyApiToken: config.coolifyApiToken }} label="Bağlantı Test Et" />
                    {config.coolifyApiUrl && (
                      <a href={config.coolifyApiUrl} target="_blank" rel="noopener noreferrer">
                        <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-zinc-500 hover:text-white">
                          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </Button>
                      </a>
                    )}
                  </div>
                  <TestResult result={testResult["test-coolify"] ?? null} />
                </>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── SSH ── */}
        <TabsContent value="ssh">
          <div className={cardCls}>
            <SectionHeader icon={Terminal} title="SSH Bağlantısı" sub="Coolify sunucusuna SSH erişimi" />
            <div className="p-5 space-y-4">
              {loadingConfig ? <div className="h-48 animate-pulse bg-white/5 rounded-lg" /> : (
                <>
                  <ConfiguredStatus configured={!!config.sshHost && (!!config.sshPassword || !!config.sshPrivateKey)} connectedLabel="Bağlı" />
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2 space-y-1.5">
                      <Label className={labelCls}>Host</Label>
                      <Input value={config.sshHost} onChange={set("sshHost")} placeholder="49.12.45.198" className={inputCls} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className={labelCls}>Port</Label>
                      <Input value={config.sshPort} onChange={set("sshPort")} placeholder="22" className={inputCls} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className={labelCls}>Kullanıcı</Label>
                    <Input value={config.sshUser} onChange={set("sshUser")} placeholder="root" className={inputCls} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={labelCls}>Şifre</Label>
                    <SecretInput value={config.sshPassword} onChange={(v) => setConfig((p) => ({ ...p, sshPassword: v }))} placeholder="SSH şifresi" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={labelCls}>Private Key (PEM formatı veya base64)</Label>
                    <SecretInput value={config.sshPrivateKey} onChange={(v) => setConfig((p) => ({ ...p, sshPrivateKey: v }))} placeholder="-----BEGIN OPENSSH PRIVATE KEY----- ..." />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <SaveBtn section="ssh" keys={["sshHost", "sshPort", "sshUser", "sshPassword", "sshPrivateKey"]} />
                    <TestBtn action="test-ssh" payload={{ sshHost: config.sshHost, sshPort: config.sshPort, sshUser: config.sshUser, sshPassword: config.sshPassword, sshPrivateKey: config.sshPrivateKey }} label="SSH Test Et" />
                  </div>
                  <TestResult result={testResult["test-ssh"] ?? null} />
                </>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── Google Drive ── */}
        <TabsContent value="drive">
          <GoogleDriveTab driveStatus={driveStatus} onRefresh={fetchDriveStatus} />
        </TabsContent>

        {/* ── Paylaşımlı Hosting Container ── */}
        <TabsContent value="hosting-stack">
          <HostingStackTab />
        </TabsContent>

        {/* ── Domain Takibi (DomScan) ── */}
        <TabsContent value="domscan">
          <div className={cardCls}>
            <SectionHeader icon={Globe} title="Domain Takibi (DomScan)" sub="Sitelere bağlı domainlerin kalan kullanım süresini ve nameserver (NS) kayıtlarını takip edin" />
            <div className="p-5 space-y-4">
              {loadingConfig ? <div className="h-32 animate-pulse bg-white/5 rounded-lg" /> : (
                <>
                  <ConfiguredStatus configured={!!domscanStatus?.connected} connectedLabel="Bağlantı Başarılı" />
                  {domscanStatus?.checkedAt && (
                    <p className="text-[11px] text-zinc-500 -mt-2">
                      Son test: {new Date(domscanStatus.checkedAt).toLocaleString("tr-TR")}
                      {!domscanStatus.connected && domscanStatus.error ? ` · ${domscanStatus.error}` : ""}
                    </p>
                  )}
                  <div className="space-y-1.5">
                    <Label className={labelCls}>DomScan API Key</Label>
                    <SecretInput value={config.domscanApiKey} onChange={(v) => setConfig((p) => ({ ...p, domscanApiKey: v }))} placeholder="dsk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" />
                    <p className="text-[11px] text-zinc-500">domscan.net üzerinden ücretsiz alınabilir — ayda 10.000 kredi, sorgu başına 2 kredi</p>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <SaveBtn section="domscan" keys={["domscanApiKey"]} />
                    <TestBtn action="test-domscan" payload={{ domscanApiKey: config.domscanApiKey }} label="Bağlantıyı Test Et" />
                  </div>
                  <TestResult result={testResult["test-domscan"] ?? null} />
                </>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── Users ── (RBAC destekli) */}
        <TabsContent value="users">
          <UsersTabRbac />
        </TabsContent>

        {/* ── Notifications ── */}
        <TabsContent value="notifications">
          <NotificationSettings />
        </TabsContent>

        {/* ── Security ── */}
        <TabsContent value="security">
          <SecurityTab />
        </TabsContent>
        </div>
      </Tabs>

      {/* ── Add User Dialog ── */}
      <Dialog open={newUserOpen} onOpenChange={setNewUserOpen}>
        <DialogContent className="bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Yeni Kullanıcı Ekle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className={labelCls}>Ad Soyad</Label>
              <Input placeholder="Ahmet Yılmaz" value={newUser.name} onChange={(e) => setNewUser((u) => ({ ...u, name: e.target.value }))} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label className={labelCls}>E-posta</Label>
              <Input type="email" placeholder="ahmet@sirket.com" value={newUser.email} onChange={(e) => setNewUser((u) => ({ ...u, email: e.target.value }))} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label className={labelCls}>Şifre (min. 8 karakter)</Label>
              <SecretInput value={newUser.password} onChange={(v) => setNewUser((u) => ({ ...u, password: v }))} placeholder="Güçlü bir şifre" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setNewUserOpen(false)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">İptal</Button>
              <Button onClick={createUser} disabled={creatingUser} className="bg-primary hover:bg-primary/90 text-white">
                {creatingUser && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}Oluştur
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Change Password Dialog ── */}
      <Dialog open={changePassOpen} onOpenChange={(o) => { setChangePassOpen(o); if (!o) setNewPass(""); }}>
        <DialogContent className="bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Şifre Değiştir — {changePassTarget?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className={labelCls}>Yeni Şifre (min. 8 karakter)</Label>
              <SecretInput value={newPass} onChange={setNewPass} placeholder="Yeni şifre" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setChangePassOpen(false)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">İptal</Button>
              <Button onClick={changePassword} disabled={changingPass || newPass.length < 8} className="bg-primary hover:bg-primary/90 text-white">
                {changingPass && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}Güncelle
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─── Google Drive Tab ───────────────────────────────────── */
function GoogleDriveTab({ driveStatus, onRefresh }: {
  driveStatus: { configured: boolean; email?: string | null; source?: string | null } | null;
  onRefresh: () => void;
}) {
  const [json, setJson] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; error?: string } | null>(null);

  async function handleSave() {
    if (!json.trim()) { toast.error("JSON ekleyin"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "google_drive_json", value: json }),
      });
      const d = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) throw new Error(d.error);
      toast.success("Google Drive ayarlandı"); setJson(""); onRefresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Hata"); }
    finally { setSaving(false); }
  }

  async function handleTest() {
    if (!json.trim()) { toast.error("Önce JSON ekleyin"); return; }
    setTesting(true); setTestResult(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test-drive", value: json }),
      });
      setTestResult(await res.json());
    } catch { setTestResult({ ok: false, error: "İstek başarısız" }); }
    finally { setTesting(false); }
  }

  async function handleRemove() {
    setRemoving(true);
    try {
      await fetch("/api/settings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove-drive" }),
      });
      toast.success("Drive bağlantısı kaldırıldı"); onRefresh();
    } finally { setRemoving(false); }
  }

  const cardCls = "bg-card border border-border rounded-lg";
  const labelCls = "text-[11px] text-zinc-500 uppercase tracking-wider";

  return (
    <div className={cardCls}>
      <SectionHeader icon={Cloud} title="Google Drive Yedekleme" sub="Yedekleri otomatik Drive'a yükler" />
      <div className="p-5 space-y-4">
        {driveStatus?.configured ? (
          <div className="flex items-center justify-between rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" strokeWidth={1.5} />
              <div>
                <p className="text-xs text-zinc-500">{driveStatus.source === "oauth" ? "Kişisel Google Drive" : "Servis Hesabı"}</p>
                <p className="text-sm font-mono text-emerald-300">{driveStatus.email ?? "Bağlı"}</p>
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={handleRemove} disabled={removing}
              className="h-8 w-8 p-0 text-zinc-500 hover:text-red-400 hover:bg-red-500/10">
              {removing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />}
            </Button>
          </div>
        ) : (
          <>
            <a href="/api/settings/google-drive/auth">
              <Button className="w-full gap-2 h-10 bg-primary hover:bg-primary/90 text-white">
                <svg className="h-4 w-4" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
                Google Hesabıyla Bağlan
              </Button>
            </a>
            <div className="border-t border-border pt-4">
              <p className="text-xs font-medium text-zinc-400 mb-3">veya Servis Hesabı JSON kullan</p>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className={labelCls}>Service Account JSON</Label>
                  <textarea
                    value={json} onChange={(e) => setJson(e.target.value)}
                    placeholder='{"type":"service_account","client_email":"...","private_key":"..."}'
                    className="w-full min-h-[90px] resize-none rounded-md border border-white/10 bg-white/5 px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-blue-500/50"
                  />
                </div>
                {json && (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={handleTest} disabled={testing}
                      className="h-8 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 gap-1.5">
                      {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.5} />}
                      Test Et
                    </Button>
                    <Button size="sm" onClick={handleSave} disabled={saving}
                      className="h-8 text-xs bg-primary hover:bg-primary/90 text-white gap-1.5">
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" strokeWidth={1.5} />}
                      Kaydet
                    </Button>
                  </div>
                )}
                {testResult && <TestResult result={testResult} />}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─── Paylaşımlı Hosting Container Tab (OpenLiteSpeed) ───── */
function HostingStackTab() {
  const cardCls = "bg-card border border-border rounded-lg";
  const inputCls = "bg-white/5 border-white/10 h-9 text-sm";
  const labelCls = "text-[11px] text-zinc-500 uppercase tracking-wider";

  const [stack, setStack] = useState<{ olsContainer: string; serviceUuid: string; coolifyServerIp: string; pmaDomain?: string } | null>(null);
  const [siteCount, setSiteCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [form, setForm] = useState({
    serviceUuid: "", serverUuid: "", coolifyServerIp: "",
    mysqlRootPassword: "", mysqlUser: "", mysqlPassword: "",
  });
  const [pmaDomain, setPmaDomain] = useState("");
  const [savingPma, setSavingPma] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/hosting-stack");
      const d = await res.json() as { configured: boolean; stack: typeof stack; siteCount: number };
      setStack(d.configured ? d.stack : null);
      setSiteCount(d.siteCount ?? 0);
      setPmaDomain(d.stack?.pmaDomain ?? "");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  async function handleSavePmaDomain() {
    if (!pmaDomain.trim()) { toast.error("Domain girin"); return; }
    setSavingPma(true);
    try {
      const res = await fetch("/api/hosting-stack", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-pma-domain", domain: pmaDomain.trim() }),
      });
      const d = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) throw new Error(d.error ?? "Kaydedilemedi");
      toast.success("phpMyAdmin domain'i ayarlandı, servis yeniden deploy ediliyor");
      fetchStatus();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Hata");
    } finally { setSavingPma(false); }
  }

  async function handleConnect() {
    if (!form.serviceUuid || !form.serverUuid || !form.coolifyServerIp || !form.mysqlRootPassword || !form.mysqlUser || !form.mysqlPassword) {
      toast.error("Tüm alanları doldurun (MySQL bilgileri dahil)"); return;
    }
    setConnecting(true);
    try {
      const res = await fetch("/api/hosting-stack", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const d = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) throw new Error(d.error ?? "Bağlanamadı");
      toast.success("Paylaşımlı Hosting Container bağlandı");
      fetchStatus();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Hata");
    } finally { setConnecting(false); }
  }

  return (
    <div className={cardCls}>
      <SectionHeader icon={Boxes} title="Paylaşımlı Hosting Container (OpenLiteSpeed)" sub="docker-compose.allinone.yml ile deploy edilen, tüm WordPress sitelerini tek container'da barındıran stack" />
      <div className="p-5 space-y-4">
        {loading ? (
          <div className="h-24 animate-pulse bg-white/5 rounded-lg" />
        ) : stack ? (
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 space-y-1.5">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" strokeWidth={1.5} />
              <p className="text-sm font-medium text-emerald-300">Bağlı</p>
            </div>
            <p className="text-xs text-zinc-500">Container: <span className="font-mono text-zinc-300">{stack.olsContainer}</span></p>
            <p className="text-xs text-zinc-500">Servis UUID: <span className="font-mono text-zinc-300">{stack.serviceUuid}</span></p>
            <p className="text-xs text-zinc-500">Bu container'da barındırılan site sayısı: <span className="text-zinc-300">{siteCount}</span></p>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-300">
            Henüz bağlı değil. Önce <code className="font-mono">docker-compose.allinone.yml</code> dosyasını
            Coolify&apos;da &quot;Docker Compose&quot; kaynağı olarak deploy edin (bkz. <code className="font-mono">docs/ALLINONE_DEPLOYMENT.md</code>),
            ardından aşağıdaki bilgileri girip bağlayın.
          </div>
        )}
        {!loading && !stack && (
          <>
            <div className="space-y-1.5">
              <Label className={labelCls}>Coolify Servis UUID</Label>
              <Input value={form.serviceUuid} onChange={(e) => setForm((p) => ({ ...p, serviceUuid: e.target.value }))} placeholder="Coolify kaynak URL'sindeki UUID" className={`${inputCls} font-mono`} data-testid="hosting-stack-service-uuid-input" />
            </div>
            <div className="space-y-1.5">
              <Label className={labelCls}>Coolify Sunucu UUID</Label>
              <Input value={form.serverUuid} onChange={(e) => setForm((p) => ({ ...p, serverUuid: e.target.value }))} placeholder="Coolify > Servers altındaki UUID" className={`${inputCls} font-mono`} data-testid="hosting-stack-server-uuid-input" />
            </div>
            <div className="space-y-1.5">
              <Label className={labelCls}>Sunucu IP</Label>
              <Input value={form.coolifyServerIp} onChange={(e) => setForm((p) => ({ ...p, coolifyServerIp: e.target.value }))} placeholder="49.12.45.198" className={inputCls} data-testid="hosting-stack-server-ip-input" />
            </div>
            <div className="border-t border-border pt-3 mt-1">
              <p className="text-xs text-zinc-500 mb-2.5">
                Bu pakete ait (docker-compose.allinone.yml içindeki <code className="font-mono">mysql</code> servisi) dedicated MySQL bilgileri —
                Coolify&apos;da compose deploy ederken girdiğiniz <code className="font-mono">MYSQL_ROOT_PASSWORD</code>/<code className="font-mono">MYSQL_USER</code>/<code className="font-mono">MYSQL_PASSWORD</code> değerleriyle aynı olmalı.
                Container adı otomatik bulunur, veritabanı yönetimi tek pakette kalsın diye ayrı tutulur.
              </p>
              <div className="grid grid-cols-1 gap-3">
                <div className="space-y-1.5">
                  <Label className={labelCls}>MySQL Root Şifre</Label>
                  <SecretInput value={form.mysqlRootPassword} onChange={(v) => setForm((p) => ({ ...p, mysqlRootPassword: v }))} placeholder="MYSQL_ROOT_PASSWORD" id="stack-mysql-root" />
                </div>
                <div className="space-y-1.5">
                  <Label className={labelCls}>MySQL Kullanıcı</Label>
                  <Input value={form.mysqlUser} onChange={(e) => setForm((p) => ({ ...p, mysqlUser: e.target.value }))} placeholder="MYSQL_USER" className={inputCls} data-testid="hosting-stack-mysql-user-input" />
                </div>
                <div className="space-y-1.5">
                  <Label className={labelCls}>MySQL Şifre</Label>
                  <SecretInput value={form.mysqlPassword} onChange={(v) => setForm((p) => ({ ...p, mysqlPassword: v }))} placeholder="MYSQL_PASSWORD" id="stack-mysql-pass" />
                </div>
              </div>
            </div>
            <Button onClick={handleConnect} disabled={connecting} className="bg-primary hover:bg-primary/90 text-white gap-1.5" data-testid="hosting-stack-connect-btn">
              {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Boxes className="h-3.5 w-3.5" strokeWidth={1.5} />}
              Bağlan
            </Button>
          </>
        )}

        {!loading && stack && (
          <div className="border-t border-border pt-4 space-y-2">
            <Label className={labelCls}>phpMyAdmin Domain</Label>
            <p className="text-xs text-zinc-500 -mt-1">mysql'e bağlı phpMyAdmin servisine bu domain'i atar (Traefik label patch + redeploy).</p>
            <div className="flex gap-2">
              <Input value={pmaDomain} onChange={(e) => setPmaDomain(e.target.value)} placeholder="pma.alaniniz.com" className={`${inputCls} flex-1`} data-testid="pma-domain-input" />
              <Button onClick={handleSavePmaDomain} disabled={savingPma} variant="outline" className="border-white/10 text-zinc-300 hover:bg-white/5 gap-1.5" data-testid="pma-domain-save-btn">
                {savingPma ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Kaydet"}
              </Button>
            </div>
            {stack.pmaDomain && (
              <p className="text-xs text-zinc-500">
                Aktif: <a href={`https://${stack.pmaDomain}`} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline font-mono">{stack.pmaDomain}</a>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}


/* ─── Security Tab ───────────────────────────────────────── */
function SecurityTab() {
  const cardCls = "bg-card border border-border rounded-lg";
  const items = [
    { label: "Session Koruması", desc: "Better-Auth ile oturum yönetimi", status: "ok" },
    { label: "Rotaya Özel Auth Guard", desc: "Her API rotası session kontrolü yapıyor", status: "ok" },
    { label: "Middleware Koruması", desc: "Dashboard sayfaları middleware ile koruluyor", status: "ok" },
    { label: "Rate Limiting", desc: "Giriş denemeleri sınırlandırılmış (15 dk bekleme)", status: "ok" },
    { label: "Hassas Veri Maskeleme", desc: "API'de token/şifre alanları ●●●●●● olarak döndürülür", status: "ok" },
    { label: "HTTPS Zorunluluğu", desc: "Coolify/Traefik SSL sertifikası sağlıyor", status: "info" },
    { label: "Veritabanı Erişimi", desc: "DATABASE_URL yalnızca ortam değişkeninden okunur, UI'dan değiştirilemez", status: "ok" },
    { label: "Auth Secret", desc: "BETTER_AUTH_SECRET yalnızca ortam değişkeninden okunur", status: "ok" },
  ];
  return (
    <div className={cardCls}>
      <SectionHeader icon={ShieldCheck} title="Güvenlik Durumu" sub="Panelin güvenlik yapılandırması" />
      <div>
        {items.map((item, i) => (
          <div key={item.label} className={`flex items-center gap-3 px-5 py-3.5 ${i > 0 ? "border-t border-white/5" : ""}`}>
            <div className={`flex h-6 w-6 items-center justify-center rounded-full shrink-0 ${item.status === "ok" ? "bg-emerald-500/15" : "bg-blue-500/15"}`}>
              {item.status === "ok"
                ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" strokeWidth={2} />
                : <ShieldCheck className="h-3.5 w-3.5 text-blue-400" strokeWidth={2} />}
            </div>
            <div>
              <p className="text-sm font-medium text-white">{item.label}</p>
              <p className="text-[11px] text-zinc-500">{item.desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** UsersTab RBAC — mevcut kullanıcı & rolüne göre yetki kontrolü ile UserSettings'i sarar. */
function UsersTabRbac() {
  const [me, setMe] = useState<{ userId: string; role: string } | null>(null);
  useEffect(() => {
    fetch("/api/me").then((r) => r.ok ? r.json() : null).then(setMe).catch(() => {});
  }, []);
  if (!me) return <div className="h-64 animate-pulse bg-card border border-border rounded-lg" />;
  return <UserSettings currentUserId={me.userId} isAdmin={me.role === "admin"} />;
}

