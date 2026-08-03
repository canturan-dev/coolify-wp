export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import {
  listDir,
  readFileContent,
  writeFileContent,
  uploadLocalFile,
  downloadFile,
  makeDir,
  deleteEntry,
  renameEntry,
  extractArchive,
  fixPermissions,
} from "@/lib/file-manager";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

const MAX_UPLOAD_SIZE = 100 * 1024 * 1024; // 100MB

async function getSharedSite(id: string) {
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return { error: "Site bulunamadı", status: 404 as const };
  if (site.hostingMode !== "shared")
    return { error: "Dosya yöneticisi sadece Paylaşımlı Hosting siteleri için kullanılabilir", status: 400 as const };
  return { site };
}

/**
 * GET /api/sites/[id]/files
 *  - ?path=rel                    → dizin listesi
 *  - ?path=rel&action=read       → dosya içeriği (max 1MB, düzenleme için)
 *  - ?path=rel&action=download   → dosya indirme (max 100MB)
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const found = await getSharedSite(id);
  if ("error" in found) return NextResponse.json({ error: found.error }, { status: found.status });

  const { searchParams } = new URL(req.url);
  const rel = searchParams.get("path") ?? "";
  const action = searchParams.get("action") ?? "list";

  try {
    if (action === "read") {
      const { content, size } = await readFileContent(found.site.domain, rel);
      return NextResponse.json({ content, size });
    }
    if (action === "download") {
      const { buffer, name } = await downloadFile(found.site.domain, rel);
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
          "Content-Length": String(buffer.length),
        },
      });
    }
    const entries = await listDir(found.site.domain, rel);
    return NextResponse.json({ path: rel, entries });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/**
 * POST /api/sites/[id]/files
 *  - multipart/form-data (file + path) → dosya yükleme
 *  - JSON { action: "save"|"mkdir"|"delete"|"rename"|"extract"|"fix-permissions", ... }
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const found = await getSharedSite(id);
  if ("error" in found) return NextResponse.json({ error: found.error }, { status: found.status });
  const domain = found.site.domain;

  const contentType = req.headers.get("content-type") ?? "";

  try {
    // ── Dosya yükleme (multipart) ──
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      const dirRel = (form.get("path") as string) ?? "";
      if (!(file instanceof File)) return NextResponse.json({ error: "Dosya gerekli" }, { status: 400 });
      if (file.size > MAX_UPLOAD_SIZE) return NextResponse.json({ error: "Yükleme limiti 100MB" }, { status: 400 });

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "coolwp-up-"));
      const localPath = path.join(tmpDir, "upload");
      try {
        await fs.writeFile(localPath, Buffer.from(await file.arrayBuffer()));
        await uploadLocalFile(domain, dirRel, file.name, localPath);
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
      return NextResponse.json({ ok: true });
    }

    // ── JSON aksiyonları ──
    const body = (await req.json()) as {
      action: string;
      path?: string;
      content?: string;
      name?: string;
    };
    const rel = body.path ?? "";

    switch (body.action) {
      case "save":
        await writeFileContent(domain, rel, body.content ?? "");
        await logActivity({ ctx, action: "site.file.save", targetType: "site", targetId: id, targetLabel: `${domain} · ${rel}` });
        return NextResponse.json({ ok: true });
      case "mkdir":
        if (!body.name) return NextResponse.json({ error: "Klasör adı gerekli" }, { status: 400 });
        await makeDir(domain, rel, body.name);
        return NextResponse.json({ ok: true });
      case "delete":
        await deleteEntry(domain, rel);
        await logActivity({ ctx, action: "site.file.delete", targetType: "site", targetId: id, targetLabel: `${domain} · ${rel}` });
        return NextResponse.json({ ok: true });
      case "rename":
        if (!body.name) return NextResponse.json({ error: "Yeni ad gerekli" }, { status: 400 });
        await renameEntry(domain, rel, body.name);
        return NextResponse.json({ ok: true });
      case "extract":
        await extractArchive(domain, rel);
        return NextResponse.json({ ok: true });
      case "fix-permissions":
        await fixPermissions(domain);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
