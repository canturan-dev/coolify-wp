export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";
import { sendAlert } from "@/lib/alerts";
import { getHostingStackInfo } from "@/lib/shared-hosting";
import { connectCoolifyServerSSH, findContainer } from "@/lib/ssh";

const SERVICE_META: Record<
  string,
  { label: string; desc: string; restartable: boolean; order: number }
> = {
  openlitespeed: { label: "OpenLiteSpeed", desc: "Web sunucusu — tüm WordPress siteleri", restartable: true, order: 1 },
  mysql: { label: "MySQL", desc: "WordPress veritabanları", restartable: true, order: 2 },
  redis: { label: "Redis", desc: "Nesne önbelleği", restartable: true, order: 3 },
  phpmyadmin: { label: "phpMyAdmin", desc: "Veritabanı yönetim arayüzü", restartable: true, order: 4 },
  app: { label: "CoolWP Panel", desc: "Bu yönetim paneli (buradan yeniden başlatılamaz)", restartable: false, order: 5 },
  db: { label: "Panel PostgreSQL", desc: "Panelin kendi veritabanı (buradan yeniden başlatılamaz)", restartable: false, order: 6 },
};

const RESTARTABLE = Object.entries(SERVICE_META)
  .filter(([, m]) => m.restartable)
  .map(([k]) => k);

/** GET /api/services — Paylaşımlı stack container'larının canlı durumu */
export async function GET() {
  try {
    await requireAuth();
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const stack = await getHostingStackInfo();
  if (!stack) return NextResponse.json({ configured: false, services: [] });

  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const shortUuid = stack.serviceUuid.replace(/-/g, "").slice(0, 12);
    const psRes = await ssh.execCommand(
      `docker ps -a --format '{{.Label "com.docker.compose.service"}}|{{.Names}}|{{.State}}|{{.Status}}' | grep -i '${shortUuid}' || true`
    );
    const statsRes = await ssh.execCommand(
      `docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}' 2>/dev/null || true`
    );

    const stats = new Map<string, { cpu: string; mem: string }>();
    for (const line of statsRes.stdout.split("\n").filter(Boolean)) {
      const [name, cpu, mem] = line.split("|");
      if (name) stats.set(name.trim(), { cpu: (cpu ?? "").trim(), mem: (mem ?? "").trim() });
    }

    const services: Array<{
      key: string;
      label: string;
      desc: string;
      restartable: boolean;
      container: string;
      state: string;
      status: string;
      cpu: string | null;
      mem: string | null;
      order: number;
    }> = [];

    for (const line of psRes.stdout.split("\n").filter(Boolean)) {
      const [svc, name, state, status] = line.split("|");
      const meta = SERVICE_META[svc?.trim() ?? ""];
      if (!meta || !name) continue;
      const st = stats.get(name.trim());
      services.push({
        key: svc.trim(),
        label: meta.label,
        desc: meta.desc,
        restartable: meta.restartable,
        container: name.trim(),
        state: (state ?? "").trim(),
        status: (status ?? "").trim(),
        cpu: st?.cpu ?? null,
        mem: st?.mem ?? null,
        order: meta.order,
      });
    }

    services.sort((a, b) => a.order - b.order);
    return NextResponse.json({ configured: true, services });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    ssh.dispose();
  }
}

/** POST /api/services — { service } → ilgili container'ı yeniden başlatır */
export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "service.restart");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = (await req.json().catch(() => ({}))) as { service?: string };
  const service = body.service ?? "";
  if (!RESTARTABLE.includes(service)) {
    return NextResponse.json({ error: "Bu servis panelden yeniden başlatılamaz" }, { status: 400 });
  }

  const stack = await getHostingStackInfo();
  if (!stack) return NextResponse.json({ error: "Paylaşımlı Hosting Container bağlı değil" }, { status: 400 });

  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const container = await findContainer(ssh, stack.serviceUuid, service);
    const res = await ssh.execCommand(`docker restart ${container}`);
    if (res.code !== 0 && res.code !== null) {
      await logActivity({ ctx, action: "service.restart", targetType: "service", targetLabel: service, status: "failed", details: (res.stderr || res.stdout).slice(0, 300) });
      return NextResponse.json({ error: `Restart hatası: ${res.stderr || res.stdout}` }, { status: 500 });
    }
    await logActivity({ ctx, action: "service.restart", targetType: "service", targetLabel: service, status: "success", details: container });
    sendAlert({
      event: "serviceRestart",
      title: `Servis yeniden başlatıldı: ${service}`,
      body: `${container} — ${ctx.email} tarafından`,
      level: "warning",
    }).catch(() => {});
    return NextResponse.json({ ok: true, container });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    ssh.dispose();
  }
}
