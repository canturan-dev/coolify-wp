export const dynamic = "force-dynamic";

import { getConfig, saveConfig, CONFIG_KEYS, type AppConfig } from "@/lib/config";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { testDomscanConnection } from "@/lib/domscan";
import { logActivity } from "@/lib/activity";

const MASK = "••••••••";

/** Tüm config ayarlarını döndürür (hassas alanlar maskelenir) */
export async function GET() {
  try {
    requirePermission(await requireAuth(), "settings.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const cfg = await getConfig();

  // Hassas alanları maskele
  const SENSITIVE: (keyof AppConfig)[] = [
    "coolifyApiToken", "sshPassword", "sshPrivateKey",
    "mysqlRootPassword", "mysqlPassword", "redisPassword",
    "domscanApiKey",
  ];

  const masked = { ...cfg } as Record<string, string>;
  for (const k of SENSITIVE) {
    if (masked[k]) masked[k] = MASK;
  }

  return NextResponse.json(masked);
}

/** Config ayarlarını kaydeder */
export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "settings.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await req.json() as Partial<AppConfig> & { action?: string };

  // Coolify API test
  // UI test butonları GET'ten gelen MASKELİ değeri ("••••••••") geri gönderiyor —
  // bu durumda kayıtlı gerçek değer kullanılmalı (aksi halde sayfa yenilendikten
  // sonra test her zaman başarısız oluyordu).
  const stored = body.action?.startsWith("test-") ? await getConfig() : null;
  const unmask = (v: string | undefined, key: keyof AppConfig) => (v === MASK ? stored?.[key] : v);

  if (body.action === "test-coolify") {
    const url = body.coolifyApiUrl;
    const token = unmask(body.coolifyApiToken, "coolifyApiToken");
    if (!url || !token) return NextResponse.json({ ok: false, error: "URL ve token gerekli" });
    try {
      const res = await fetch(`${url}/api/v1/version`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return NextResponse.json({ ok: false, error: `HTTP ${res.status}` });
      // Coolify /version endpoint düz metin döner (ör. "4.1.2"), JSON değil —
      // JSON.parse burada "Unexpected non-whitespace character after JSON" hatası verirdi.
      const version = (await res.text()).trim();
      return NextResponse.json({ ok: true, version: version || "?" });
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Bağlantı hatası" });
    }
  }

  // SSH test
  if (body.action === "test-ssh") {
    const { sshHost, sshPort, sshUser } = body;
    const sshPassword = unmask(body.sshPassword, "sshPassword");
    const sshPrivateKey = unmask(body.sshPrivateKey, "sshPrivateKey");
    const { NodeSSH } = await import("node-ssh");
    const ssh = new NodeSSH();
    try {
      if (sshPassword) {
        await ssh.connect({ host: sshHost, port: Number(sshPort || 22), username: sshUser, password: sshPassword, readyTimeout: 8000 });
      } else if (sshPrivateKey) {
        await ssh.connect({ host: sshHost, port: Number(sshPort || 22), username: sshUser, privateKey: sshPrivateKey, readyTimeout: 8000 });
      } else {
        return NextResponse.json({ ok: false, error: "Şifre veya private key gerekli" });
      }
      const { stdout } = await ssh.execCommand("echo ok");
      return NextResponse.json({ ok: stdout.trim() === "ok" });
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "SSH hatası" });
    } finally {
      ssh.dispose();
    }
  }

  // DomScan (domain WHOIS takibi) bağlantı testi — başarılıysa sonuç kalıcı olarak kaydedilir
  // (Ayarlar sayfasında sayfa yenilense de "Bağlantı Başarılı" rozeti görünsün diye)
  if (body.action === "test-domscan") {
    const apiKey = (body as Partial<AppConfig>).domscanApiKey;
    const result = await testDomscanConnection(apiKey && apiKey !== MASK ? apiKey : undefined);
    return NextResponse.json(result);
  }

  // Save — sadece bilinen key'leri kabul et, boş değerleri atla
  const updates: Partial<AppConfig> = {};
  for (const key of CONFIG_KEYS) {
    const val = body[key];
    // Maskeliyse kaydetme
    if (val !== undefined && val !== null && val !== MASK) {
      (updates as Record<string, string>)[key] = String(val);
    }
  }
  await saveConfig(updates);
  await logActivity({
    ctx, action: "settings.config.update", targetType: "setting",
    targetLabel: Object.keys(updates).join(", ").slice(0, 300),
  });

  return NextResponse.json({ ok: true });
}
