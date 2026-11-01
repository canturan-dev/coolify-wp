/**
 * Sunucu (host) sistem metriklerini SSH ile canlı olarak alır.
 * Coolify sunucusuna bağlanıp /proc'tan CPU, bellek ve disk bilgilerini okur.
 */
import { getHostingStackInfo } from "@/lib/shared-hosting";
import { connectCoolifyServerSSH } from "@/lib/ssh";

export interface ServerMetrics {
  ok: boolean;
  cpu: { count: number; loadAvg: [number, number, number]; usagePercent: number } | null;
  memory: { totalMb: number; usedMb: number; availableMb: number; usagePercent: number } | null;
  disk: { totalGb: number; usedGb: number; availableGb: number; usagePercent: number; mount: string } | null;
  uptime: string | null;
  containers: { running: number; total: number } | null;
  error?: string;
}

export async function getServerMetrics(): Promise<ServerMetrics> {
  const empty: ServerMetrics = { ok: false, cpu: null, memory: null, disk: null, uptime: null, containers: null };
  const stack = await getHostingStackInfo();
  if (!stack) return { ...empty, error: "Paylaşımlı Hosting Container bağlı değil" };

  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    // Tek bir bileşik komutla tüm metrikleri al (SSH çağrı sayısını minimize et)
    const cmd = `
      echo "===LOADAVG==="; cat /proc/loadavg;
      echo "===CPUINFO==="; nproc;
      echo "===MEMINFO==="; free -m | grep -E '^(Mem|Swap):';
      echo "===DISKINFO==="; df -BG / | tail -1;
      echo "===UPTIME==="; uptime -p;
      echo "===DOCKER==="; docker ps -q --no-trunc | wc -l; docker ps -aq --no-trunc | wc -l;
    `.replace(/\s+/g, " ");

    const res = await ssh.execCommand(cmd);
    if (res.code !== 0) return { ...empty, error: res.stderr || "SSH komutu başarısız" };

    const parts = res.stdout.split(/===[A-Z]+===/).map((s) => s.trim());
    // parts[0] boş (ilk marker öncesi), sonrası: loadavg, cpuinfo, meminfo, diskinfo, uptime, docker
    const [loadRaw = "", cpuRaw = "", memRaw = "", diskRaw = "", uptimeRaw = "", dockerRaw = ""] = parts.slice(1);

    // Load Average
    const load = loadRaw.split(/\s+/).slice(0, 3).map(Number) as [number, number, number];
    const cpuCount = parseInt(cpuRaw, 10) || 1;
    const usagePercent = Math.min(100, Math.round((load[0] / cpuCount) * 100));

    // Memory (free -m)
    const memLine = memRaw.split("\n").find((l) => l.startsWith("Mem:")) ?? "";
    const memNums = memLine.split(/\s+/).slice(1).map(Number);
    // free -m çıktısı: total used free shared buff/cache available
    const memTotal = memNums[0] ?? 0;
    const memUsed = memNums[1] ?? 0;
    const memAvail = memNums[5] ?? memTotal - memUsed;
    const memPercent = memTotal > 0 ? Math.round(((memTotal - memAvail) / memTotal) * 100) : 0;

    // Disk (df -BG /)
    const diskParts = diskRaw.split(/\s+/);
    const diskTotal = parseInt(diskParts[1]?.replace("G", "") ?? "0", 10);
    const diskUsed = parseInt(diskParts[2]?.replace("G", "") ?? "0", 10);
    const diskAvail = parseInt(diskParts[3]?.replace("G", "") ?? "0", 10);
    const diskPercent = parseInt(diskParts[4]?.replace("%", "") ?? "0", 10);

    // Docker containers
    const [running, total] = dockerRaw.split("\n").map((n) => parseInt(n.trim(), 10) || 0);

    return {
      ok: true,
      cpu: { count: cpuCount, loadAvg: load, usagePercent },
      memory: { totalMb: memTotal, usedMb: memTotal - memAvail, availableMb: memAvail, usagePercent: memPercent },
      disk: { totalGb: diskTotal, usedGb: diskUsed, availableGb: diskAvail, usagePercent: diskPercent, mount: "/" },
      uptime: uptimeRaw || null,
      containers: { running, total },
    };
  } catch (err) {
    return { ...empty, error: err instanceof Error ? err.message : String(err) };
  } finally {
    ssh.dispose();
  }
}
