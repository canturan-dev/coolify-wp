/**
 * Paylaşımlı Hosting (OpenLiteSpeed) dosya yöneticisi — tüm işlemler SSH +
 * `docker exec` üzerinden, sitenin docroot'u (/var/www/vhosts/{domain}/html)
 * ile SINIRLI olarak yapılır (path traversal koruması: safeJoin).
 */
import { NodeSSH } from "node-ssh";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { connectCoolifyServerSSH } from "@/lib/ssh";
import { ensureHostingStack, resolveOlsContainer, olsDocRoot } from "@/lib/shared-hosting";

export interface FileEntry {
  name: string;
  type: "dir" | "file" | "link" | "other";
  size: number;
  mtime: number; // epoch (saniye)
  perms: string; // ör. "644"
}

const MAX_EDIT_SIZE = 1 * 1024 * 1024; // 1MB — panelde düzenlenebilir dosya limiti
const MAX_DOWNLOAD_SIZE = 100 * 1024 * 1024; // 100MB

/** Tek tırnak bağlamı için shell escape */
function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
/** Çift tırnak bağlamı için shell escape (sh -c içindeki path'ler) */
function dq(s: string): string {
  return `"${s.replace(/[\\"$`]/g, (m) => "\\" + m)}"`;
}

/** Rölatif yolu docroot altına güvenli şekilde ekler (".." engellenir) */
export function safeJoin(domain: string, rel: string): string {
  const root = olsDocRoot(domain);
  const parts = (rel || "").split("/").filter((s) => s && s !== ".");
  if (parts.some((p) => p === ".." || p.includes("\0"))) throw new Error("Geçersiz dosya yolu");
  return parts.length ? `${root}/${parts.join("/")}` : root;
}

export function safeName(name: string): string {
  const n = (name || "").trim();
  if (!n || n === "." || n === ".." || n.includes("/") || n.includes("\0")) {
    throw new Error("Geçersiz dosya/klasör adı");
  }
  return n;
}

type OlsCtx = {
  ssh: NodeSSH;
  container: string;
  run: (cmd: string) => Promise<{ stdout: string; stderr: string; code: number | null }>;
};

async function withOls<T>(fn: (ctx: OlsCtx) => Promise<T>): Promise<T> {
  const stack = await ensureHostingStack();
  const ssh = await connectCoolifyServerSSH(stack.coolifyServerIp);
  try {
    const container = await resolveOlsContainer(ssh, stack);
    const run = (cmd: string) => ssh.execCommand(`docker exec -u 0 ${container} sh -c ${shq(cmd)}`);
    return await fn({ ssh, container, run });
  } finally {
    ssh.dispose();
  }
}

function ensureOk(res: { stdout: string; stderr: string; code: number | null }, msg: string) {
  if (res.code !== 0 && res.code !== null) throw new Error(`${msg}: ${res.stderr || res.stdout}`);
}

/**
 * Sembolik bağ (symlink) koruması: `safeJoin` sadece ".." bileşenlerini
 * engelliyor — ama komutlar container'da ROOT olarak çalıştığı için docroot
 * içindeki bir symlink (ör. bir eklentinin/site sahibinin oluşturduğu
 * `x -> /etc` veya `x -> ../../başka-site.com`) üzerinden docroot DIŞINA
 * okuma/yazma/silme yapılabiliyordu. Gerçek (çözümlenmiş) yolun docroot
 * altında kaldığı doğrulanır. `mode: "parent"` → son bileşen takip edilmez
 * (silme/yeniden adlandırma symlink'in kendisine uygulanır, hedefine değil).
 */
async function assertInsideRoot(
  run: OlsCtx["run"],
  domain: string,
  p: string,
  mode: "full" | "parent" = "full"
): Promise<void> {
  const root = olsDocRoot(domain);
  const target = mode === "parent" ? p.slice(0, p.lastIndexOf("/")) || root : p;
  const res = await run(`readlink -m ${dq(root)} && readlink -m ${dq(target)}`);
  if (res.code !== 0 && res.code !== null) return; // readlink yoksa/başarısızsa mevcut davranış korunur
  const [realRoot, realTarget] = res.stdout.split("\n").map((s) => s.trim());
  if (!realRoot || !realTarget) return;
  if (realTarget !== realRoot && !realTarget.startsWith(realRoot + "/")) {
    throw new Error("Geçersiz dosya yolu (docroot dışına işaret eden sembolik bağ)");
  }
}

/** Yerel bir dosyayı sunucu üzerinden container içine kopyalar + www-data sahipliği verir */
async function pushLocalFile(ctx: OlsCtx, localPath: string, containerPath: string): Promise<void> {
  const remoteTmp = `/tmp/coolwp_fm_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  await ctx.ssh.putFile(localPath, remoteTmp);
  const cp = await ctx.ssh.execCommand(
    `docker cp ${shq(remoteTmp)} ${ctx.container}:${shq(containerPath)}; rc=$?; rm -f ${shq(remoteTmp)}; exit $rc`
  );
  if (cp.code !== 0 && cp.code !== null) {
    throw new Error(`Dosya container'a kopyalanamadı: ${cp.stderr || cp.stdout}`);
  }
  await ctx.run(`chown www-data:www-data ${dq(containerPath)}`);
}

export async function listDir(domain: string, rel: string): Promise<FileEntry[]> {
  return withOls(async ({ run }) => {
    const p = safeJoin(domain, rel);
    await assertInsideRoot(run, domain, p);
    const res = await run(`find ${dq(p)} -maxdepth 1 -mindepth 1 -printf '%y\\t%s\\t%T@\\t%m\\t%f\\n'`);
    ensureOk(res, "Dizin okunamadı");
    const entries: FileEntry[] = res.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [y, size, mt, perms, ...nameParts] = line.split("\t");
        return {
          name: nameParts.join("\t"),
          type: (y === "d" ? "dir" : y === "f" ? "file" : y === "l" ? "link" : "other") as FileEntry["type"],
          size: Number(size) || 0,
          mtime: Math.floor(Number(mt) || 0),
          perms: perms ?? "",
        };
      });
    entries.sort(
      (a, b) =>
        (a.type === "dir" ? 0 : 1) - (b.type === "dir" ? 0 : 1) || a.name.localeCompare(b.name)
    );
    return entries;
  });
}

export async function readFileContent(domain: string, rel: string): Promise<{ content: string; size: number }> {
  return withOls(async ({ run }) => {
    const p = safeJoin(domain, rel);
    await assertInsideRoot(run, domain, p);
    const st = await run(`stat -c %s ${dq(p)}`);
    ensureOk(st, "Dosya bulunamadı");
    const size = Number(st.stdout.trim()) || 0;
    if (size > MAX_EDIT_SIZE) {
      throw new Error(`Dosya panelde düzenlemek için çok büyük (${Math.round(size / 1024)} KB). İndirip düzenleyin.`);
    }
    const res = await run(`base64 ${dq(p)}`);
    ensureOk(res, "Dosya okunamadı");
    return { content: Buffer.from(res.stdout.replace(/\s/g, ""), "base64").toString("utf-8"), size };
  });
}

export async function writeFileContent(domain: string, rel: string, content: string): Promise<void> {
  if (Buffer.byteLength(content, "utf-8") > MAX_EDIT_SIZE) throw new Error("İçerik 1MB'den büyük olamaz");
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "coolwp-fm-"));
  const localPath = path.join(tmpDir, "file");
  try {
    await fs.writeFile(localPath, content, "utf-8");
    await withOls(async (ctx) => {
      const p = safeJoin(domain, rel);
      await assertInsideRoot(ctx.run, domain, p);
      await pushLocalFile(ctx, localPath, p);
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function uploadLocalFile(domain: string, dirRel: string, fileName: string, localPath: string): Promise<void> {
  const name = safeName(fileName);
  await withOls(async (ctx) => {
    const p = safeJoin(domain, dirRel ? `${dirRel}/${name}` : name);
    await assertInsideRoot(ctx.run, domain, p);
    await pushLocalFile(ctx, localPath, p);
  });
}

export async function downloadFile(domain: string, rel: string): Promise<{ buffer: Buffer; name: string }> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "coolwp-dl-"));
  const localPath = path.join(tmpDir, "file");
  try {
    return await withOls(async (ctx) => {
      const p = safeJoin(domain, rel);
      await assertInsideRoot(ctx.run, domain, p);
      const st = await ctx.run(`stat -c %s ${dq(p)}`);
      ensureOk(st, "Dosya bulunamadı");
      const size = Number(st.stdout.trim()) || 0;
      if (size > MAX_DOWNLOAD_SIZE) throw new Error("İndirme limiti 100MB");
      const remoteTmp = `/tmp/coolwp_dl_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      try {
        const cp = await ctx.ssh.execCommand(`docker cp ${ctx.container}:${shq(p)} ${shq(remoteTmp)}`);
        if (cp.code !== 0 && cp.code !== null) throw new Error(`docker cp hatası: ${cp.stderr || cp.stdout}`);
        await ctx.ssh.getFile(localPath, remoteTmp);
      } finally {
        // getFile hata verse de sunucudaki geçici kopya silinsin (önceden sızıyordu)
        await ctx.ssh.execCommand(`rm -rf ${shq(remoteTmp)}`).catch(() => {});
      }
      const buffer = await fs.readFile(localPath);
      return { buffer, name: p.split("/").pop() || "download" };
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function makeDir(domain: string, rel: string, name: string): Promise<void> {
  const n = safeName(name);
  await withOls(async ({ run }) => {
    const p = safeJoin(domain, rel ? `${rel}/${n}` : n);
    await assertInsideRoot(run, domain, p);
    ensureOk(await run(`mkdir -p ${dq(p)} && chown www-data:www-data ${dq(p)}`), "Klasör oluşturulamadı");
  });
}

export async function deleteEntry(domain: string, rel: string): Promise<void> {
  await withOls(async ({ run }) => {
    const p = safeJoin(domain, rel);
    if (p === olsDocRoot(domain)) throw new Error("Kök dizin silinemez");
    await assertInsideRoot(run, domain, p, "parent");
    ensureOk(await run(`rm -rf ${dq(p)}`), "Silinemedi");
  });
}

export async function renameEntry(domain: string, rel: string, newName: string): Promise<void> {
  const n = safeName(newName);
  await withOls(async ({ run }) => {
    const p = safeJoin(domain, rel);
    if (p === olsDocRoot(domain)) throw new Error("Kök dizin yeniden adlandırılamaz");
    await assertInsideRoot(run, domain, p, "parent");
    const parent = p.slice(0, p.lastIndexOf("/"));
    ensureOk(await run(`mv ${dq(p)} ${dq(`${parent}/${n}`)}`), "Yeniden adlandırılamadı");
  });
}

/** .zip / .tar.gz / .tgz / .tar arşivini bulunduğu klasöre çıkarır */
export async function extractArchive(domain: string, rel: string): Promise<void> {
  await withOls(async (ctx) => {
    const p = safeJoin(domain, rel);
    await assertInsideRoot(ctx.run, domain, p);
    const dir = p.slice(0, p.lastIndexOf("/")) || olsDocRoot(domain);
    const lower = p.toLowerCase();

    if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) {
      ensureOk(await ctx.run(`tar -xzf ${dq(p)} -C ${dq(dir)}`), "Arşiv çıkarılamadı");
    } else if (lower.endsWith(".tar")) {
      ensureOk(await ctx.run(`tar -xf ${dq(p)} -C ${dq(dir)}`), "Arşiv çıkarılamadı");
    } else if (lower.endsWith(".zip")) {
      const has = await ctx.run(`command -v unzip >/dev/null 2>&1 && echo yes || echo no`);
      if (has.stdout.trim() === "yes") {
        ensureOk(await ctx.run(`cd ${dq(dir)} && unzip -o -q ${dq(p)}`), "Zip çıkarılamadı");
      } else {
        // Container'da unzip yoksa: host üzerinde çıkar, geri kopyala
        const hostHas = await ctx.ssh.execCommand(`command -v unzip >/dev/null 2>&1 && echo yes || echo no`);
        if (hostHas.stdout.trim() !== "yes") throw new Error("Sunucuda 'unzip' aracı bulunamadı");
        const tmp = `/tmp/coolwp_unzip_${Date.now()}`;
        const res = await ctx.ssh.execCommand(
          `mkdir -p ${tmp}/out && docker cp ${ctx.container}:${shq(p)} ${tmp}/a.zip && unzip -o -q ${tmp}/a.zip -d ${tmp}/out && docker cp ${tmp}/out/. ${ctx.container}:${shq(dir)} && rm -rf ${tmp}`
        );
        if (res.code !== 0 && res.code !== null) {
          await ctx.ssh.execCommand(`rm -rf ${tmp}`).catch(() => {});
          throw new Error(`Zip çıkarılamadı: ${res.stderr || res.stdout}`);
        }
      }
    } else {
      throw new Error("Desteklenen arşiv formatları: .zip, .tar.gz, .tgz, .tar");
    }
    await ctx.run(`chown -R www-data:www-data ${dq(dir)}`);
  });
}

/** Docroot genelinde sahiplik + izin düzeltme (www-data, 755/644) */
export async function fixPermissions(domain: string): Promise<void> {
  await withOls(async ({ run }) => {
    const root = olsDocRoot(domain);
    ensureOk(
      await run(
        `chown -R www-data:www-data ${dq(root)} && find ${dq(root)} -type d -exec chmod 755 {} + && find ${dq(root)} -type f -exec chmod 644 {} +`
      ),
      "İzinler düzeltilemedi"
    );
  });
}

/**
 * Bir dosyanın SON `maxBytes`'ını okur (`readFileContent`'in 1MB düzenleme
 * limitine takılmadan) — debug.log gibi büyüyebilen dosyalar için "canlı
 * görüntüleyici" amacıyla kullanılır. Dosya yoksa hata fırlatmaz, `exists:
 * false` döner.
 */
export async function tailFile(
  domain: string,
  rel: string,
  maxBytes = 200_000
): Promise<{ content: string; size: number; exists: boolean }> {
  return withOls(async ({ run }) => {
    const p = safeJoin(domain, rel);
    await assertInsideRoot(run, domain, p);
    const st = await run(`stat -c %s ${dq(p)} 2>/dev/null || echo -1`);
    const size = Number(st.stdout.trim());
    if (!Number.isFinite(size) || size < 0) return { content: "", size: 0, exists: false };
    // Shell'e yalnızca pozitif tamsayı geçsin (çağıran taraf string/NaN verse bile)
    const bytes = Math.max(1, Math.floor(Number(maxBytes)) || 200_000);
    const res = await run(`tail -c ${bytes} ${dq(p)} | base64 -w0`);
    ensureOk(res, "Dosya okunamadı");
    return { content: Buffer.from(res.stdout.replace(/\s/g, ""), "base64").toString("utf-8"), size, exists: true };
  });
}

/** Bir dosyayı sıfır boyuta indirir (silmez) — debug.log temizleme için. */
export async function clearFile(domain: string, rel: string): Promise<void> {
  await withOls(async ({ run }) => {
    const p = safeJoin(domain, rel);
    await assertInsideRoot(run, domain, p);
    ensureOk(await run(`: > ${dq(p)} && chown www-data:www-data ${dq(p)}`), "Dosya temizlenemedi");
  });
}
