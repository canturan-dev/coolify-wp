"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Folder, File as FileIcon, RefreshCw, Loader2, Upload, FolderPlus, FilePlus,
  Download, Trash2, Pencil, PackageOpen, Wrench, ChevronRight, Home, Link2, Search,
} from "lucide-react";

interface FileEntry {
  name: string;
  type: "dir" | "file" | "link" | "other";
  size: number;
  mtime: number;
  perms: string;
}

const EDITABLE_EXT = /\.(php|js|css|html|htm|txt|json|xml|md|htaccess|ini|conf|log|sql|env|yml|yaml|svg)$/i;
const ARCHIVE_EXT = /\.(zip|tar\.gz|tgz|tar)$/i;

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function fmtDate(epoch: number): string {
  if (!epoch) return "—";
  return new Date(epoch * 1000).toLocaleDateString("tr-TR", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export default function FileManager({ siteId }: { siteId: string }) {
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<{ name: string; content: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null);
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [createOpen, setCreateOpen] = useState<"file" | "dir" | null>(null);
  const [createName, setCreateName] = useState("");
  const [search, setSearch] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Hızlı klasör geçişlerinde eski (yavaş) yanıt yenisinin üzerine yazmasın:
  // yalnızca son isteğin ve hâlâ gösterilen klasörün sonucu uygulanır.
  const listReqRef = useRef(0);
  const currentPathRef = useRef(path);

  const rel = (name: string) => (path ? `${path}/${name}` : name);

  const fetchList = useCallback(async (p: string) => {
    if (p !== currentPathRef.current) return; // artık gösterilmeyen klasörün yenilemesi
    const req = ++listReqRef.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/files?path=${encodeURIComponent(p)}`);
      const data = await res.json();
      if (req !== listReqRef.current) return;
      if (!res.ok) throw new Error(data.error ?? "Dizin okunamadı");
      setEntries(data.entries ?? []);
    } catch (e) {
      if (req === listReqRef.current) toast.error(e instanceof Error ? e.message : "Dizin okunamadı");
    } finally {
      if (req === listReqRef.current) setLoading(false);
    }
  }, [siteId]);

  useEffect(() => {
    currentPathRef.current = path;
    queueMicrotask(() => fetchList(path));
  }, [path, fetchList]);

  function navigate(p: string) {
    setPath(p);
    setSearch("");
  }

  const filteredEntries = entries.filter((e) => !search || e.name.toLowerCase().includes(search.toLowerCase()));

  async function jsonAction(body: Record<string, unknown>, okMsg: string, busyKey: string) {
    setBusy(busyKey);
    try {
      const res = await fetch(`/api/sites/${siteId}/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "İşlem başarısız");
      toast.success(okMsg);
      fetchList(path);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "İşlem başarısız");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function openEditor(entry: FileEntry) {
    setBusy(`read-${entry.name}`);
    try {
      const res = await fetch(`/api/sites/${siteId}/files?path=${encodeURIComponent(rel(entry.name))}&action=read`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Dosya okunamadı");
      setEditTarget({ name: entry.name, content: data.content });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Dosya okunamadı");
    } finally {
      setBusy(null);
    }
  }

  async function saveEditor() {
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/sites/${siteId}/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", path: rel(editTarget.name), content: editTarget.content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Kaydedilemedi");
      toast.success(`${editTarget.name} kaydedildi`);
      setEditTarget(null);
      fetchList(path);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 100 * 1024 * 1024) { toast.error("Yükleme limiti 100MB"); return; }
    setBusy("upload");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("path", path);
      const res = await fetch(`/api/sites/${siteId}/files`, { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Yükleme başarısız");
      toast.success(`${file.name} yüklendi`);
      fetchList(path);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Yükleme başarısız");
    } finally {
      setBusy(null);
    }
  }

  async function handleCreate() {
    if (!createName.trim() || busy === "create") return;
    const isDir = createOpen === "dir";
    const ok = isDir
      ? await jsonAction({ action: "mkdir", path, name: createName.trim() }, "Klasör oluşturuldu", "create")
      : await jsonAction({ action: "save", path: rel(createName.trim()), content: "" }, "Dosya oluşturuldu", "create");
    if (ok) { setCreateOpen(null); setCreateName(""); }
  }

  const crumbs = path ? path.split("/") : [];

  return (
    <div className="space-y-3" data-testid="file-manager">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Breadcrumb */}
        <div className="flex items-center gap-1 text-xs font-mono text-zinc-500 overflow-x-auto">
          <button onClick={() => navigate("")} className="flex items-center gap-1 hover:text-white transition-colors shrink-0" data-testid="fm-breadcrumb-root">
            <Home className="h-3 w-3" strokeWidth={1.5} /> html
          </button>
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1 shrink-0">
              <ChevronRight className="h-3 w-3 text-zinc-700" />
              <button onClick={() => navigate(crumbs.slice(0, i + 1).join("/"))} className="hover:text-white transition-colors">{c}</button>
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleUpload} data-testid="fm-upload-input" />
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={busy === "upload"} className="h-7 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5" data-testid="fm-upload-btn">
            {busy === "upload" ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Upload className="h-3 w-3 mr-1.5" strokeWidth={1.5} />}
            Yükle
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setCreateOpen("dir"); setCreateName(""); }} className="h-7 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5" data-testid="fm-new-folder-btn">
            <FolderPlus className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Klasör
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setCreateOpen("file"); setCreateName(""); }} className="h-7 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5" data-testid="fm-new-file-btn">
            <FilePlus className="h-3 w-3 mr-1.5" strokeWidth={1.5} /> Dosya
          </Button>
          <Button variant="outline" size="sm" onClick={() => jsonAction({ action: "fix-permissions" }, "İzinler düzeltildi (www-data, 755/644)", "perms")} disabled={busy === "perms"} className="h-7 text-xs border-white/10 text-zinc-400 hover:text-amber-300 hover:bg-amber-500/5" data-testid="fm-fix-perms-btn">
            {busy === "perms" ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Wrench className="h-3 w-3 mr-1.5" strokeWidth={1.5} />}
            İzinleri Düzelt
          </Button>
          <Button variant="ghost" size="sm" onClick={() => fetchList(path)} disabled={loading} className="h-7 text-xs text-zinc-500 hover:text-white" data-testid="fm-refresh-btn">
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
          </Button>
        </div>
      </div>

      {/* Arama */}
      <div className="relative max-w-xs">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" strokeWidth={1.5} />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Bu klasörde ara..."
          className="pl-8 h-8 text-xs bg-white/5 border-white/10"
          data-testid="fm-search-input"
        />
      </div>

      {/* Listing */}
      {loading ? (
        <div className="space-y-2">{[...Array(6)].map((_, i) => <div key={i} className="h-10 animate-pulse bg-card rounded-lg" />)}</div>
      ) : (
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          {entries.length > 0 && (
            <div className="hidden sm:flex items-center gap-3 px-4 py-2 border-b border-white/5" data-testid="fm-column-headers">
              <div className="h-4 w-4 shrink-0" />
              <span className="flex-1 min-w-0 overline !text-[9px]" data-testid="table-header-name">Ad</span>
              <span className="overline !text-[9px] w-16 text-right shrink-0" data-testid="table-header-size">Boyut</span>
              <span className="overline !text-[9px] w-14 text-center hidden md:block shrink-0" data-testid="table-header-permissions">İzin</span>
              <span className="overline !text-[9px] w-32 hidden lg:block shrink-0" data-testid="table-header-date">Değiştirilme</span>
              <div className="w-[88px] shrink-0" />
            </div>
          )}
          {path && (
            <button onClick={() => navigate(path.split("/").slice(0, -1).join("/"))} className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-white/5 transition-colors text-left" data-testid="fm-up-btn">
              <Folder className="h-4 w-4 text-zinc-600" strokeWidth={1.5} />
              <span className="text-sm font-mono text-zinc-500">..</span>
            </button>
          )}
          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-zinc-600">
              <Folder className="h-7 w-7 mb-2 opacity-20" strokeWidth={1} />
              <p className="text-xs">Bu klasör boş</p>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-zinc-600">
              <Search className="h-7 w-7 mb-2 opacity-20" strokeWidth={1} />
              <p className="text-xs">&quot;{search}&quot; ile eşleşen dosya/klasör yok</p>
            </div>
          ) : (
            filteredEntries.map((entry, i) => (
              <div key={entry.name} className={`group flex items-center gap-3 px-4 py-2 hover:bg-white/5 transition-colors ${i > 0 || path ? "border-t border-white/5" : ""}`} data-testid={`fm-entry-${entry.name}`}>
                {entry.type === "dir" ? (
                  <Folder className="h-4 w-4 text-blue-400 shrink-0" strokeWidth={1.5} />
                ) : entry.type === "link" ? (
                  <Link2 className="h-4 w-4 text-violet-400 shrink-0" strokeWidth={1.5} />
                ) : (
                  <FileIcon className="h-4 w-4 text-zinc-500 shrink-0" strokeWidth={1.5} />
                )}
                <button
                  className={`flex-1 min-w-0 text-left ${entry.type === "dir" ? "cursor-pointer" : EDITABLE_EXT.test(entry.name) ? "cursor-pointer" : "cursor-default"}`}
                  onClick={() => {
                    if (entry.type === "dir") navigate(rel(entry.name));
                    else if (EDITABLE_EXT.test(entry.name)) openEditor(entry);
                  }}
                >
                  <span className={`text-sm font-mono truncate block ${entry.type === "dir" ? "text-white group-hover:text-blue-300" : "text-zinc-300"}`}>
                    {entry.name}
                  </span>
                </button>
                <span className="font-mono text-[10px] text-zinc-600 w-16 text-right hidden sm:block shrink-0">{entry.type === "dir" ? "—" : fmtSize(entry.size)}</span>
                <span className="font-mono text-[10px] text-zinc-600 w-14 text-center hidden md:block shrink-0">{entry.perms}</span>
                <span className="font-mono text-[10px] text-zinc-600 w-32 hidden lg:block shrink-0">{fmtDate(entry.mtime)}</span>
                <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  {entry.type === "file" && EDITABLE_EXT.test(entry.name) && (
                    <Button variant="ghost" size="sm" onClick={() => openEditor(entry)} disabled={!!busy} className="h-6 w-6 p-0 text-zinc-500 hover:text-white" title="Düzenle" data-testid={`fm-edit-${entry.name}`}>
                      {busy === `read-${entry.name}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Pencil className="h-3 w-3" strokeWidth={1.5} />}
                    </Button>
                  )}
                  {entry.type === "file" && ARCHIVE_EXT.test(entry.name) && (
                    <Button variant="ghost" size="sm" onClick={() => jsonAction({ action: "extract", path: rel(entry.name) }, "Arşiv çıkarıldı", `extract-${entry.name}`)} disabled={!!busy} className="h-6 w-6 p-0 text-zinc-500 hover:text-emerald-400" title="Arşivi Çıkar" data-testid={`fm-extract-${entry.name}`}>
                      {busy === `extract-${entry.name}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <PackageOpen className="h-3 w-3" strokeWidth={1.5} />}
                    </Button>
                  )}
                  {entry.type === "file" && (
                    <a href={`/api/sites/${siteId}/files?path=${encodeURIComponent(rel(entry.name))}&action=download`} download>
                      <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-zinc-500 hover:text-white" title="İndir" data-testid={`fm-download-${entry.name}`}>
                        <Download className="h-3 w-3" strokeWidth={1.5} />
                      </Button>
                    </a>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => { setRenameTarget(entry); setRenameValue(entry.name); }} className="h-6 w-6 p-0 text-zinc-500 hover:text-white" title="Yeniden Adlandır" data-testid={`fm-rename-${entry.name}`}>
                    <Pencil className="h-3 w-3 rotate-90" strokeWidth={1.5} />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(entry)} className="h-6 w-6 p-0 text-zinc-600 hover:text-red-400" title="Sil" data-testid={`fm-delete-${entry.name}`}>
                    <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Editor dialog */}
      <Dialog open={!!editTarget} onOpenChange={(o) => !o && !savingEdit && setEditTarget(null)}>
        <DialogContent className="max-w-3xl bg-card border-white/10" data-testid="fm-editor-dialog">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm">{path ? `${path}/` : ""}{editTarget?.name}</DialogTitle>
          </DialogHeader>
          <Textarea
            value={editTarget?.content ?? ""}
            onChange={(e) => setEditTarget((t) => (t ? { ...t, content: e.target.value } : t))}
            className="font-mono text-xs bg-black/40 border-white/10 min-h-[50vh] max-h-[60vh]"
            spellCheck={false}
            data-testid="fm-editor-textarea"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={savingEdit} onClick={() => setEditTarget(null)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">İptal</Button>
            <Button onClick={saveEditor} disabled={savingEdit} className="bg-primary hover:bg-primary/90 text-white" data-testid="fm-editor-save-btn">
              {savingEdit && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Kaydet
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create dialog */}
      <Dialog open={!!createOpen} onOpenChange={(o) => !o && setCreateOpen(null)}>
        <DialogContent className="max-w-sm bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">{createOpen === "dir" ? "Yeni Klasör" : "Yeni Dosya"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400 uppercase tracking-wider">Ad</Label>
              <Input value={createName} onChange={(e) => setCreateName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleCreate()} placeholder={createOpen === "dir" ? "yeni-klasor" : "dosya.php"} className="bg-white/5 border-white/10 font-mono" data-testid="fm-create-name-input" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCreateOpen(null)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">İptal</Button>
              <Button onClick={handleCreate} disabled={!createName.trim() || busy === "create"} className="bg-primary hover:bg-primary/90 text-white" data-testid="fm-create-submit-btn">
                {busy === "create" && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Oluştur
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Rename dialog */}
      <Dialog open={!!renameTarget} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent className="max-w-sm bg-card border-white/10">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Yeniden Adlandır</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} className="bg-white/5 border-white/10 font-mono" data-testid="fm-rename-input" />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRenameTarget(null)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5">İptal</Button>
              <Button
                onClick={async () => {
                  if (!renameTarget) return;
                  const ok = await jsonAction({ action: "rename", path: rel(renameTarget.name), name: renameValue.trim() }, "Yeniden adlandırıldı", "rename");
                  if (ok) setRenameTarget(null);
                }}
                disabled={!renameValue.trim() || busy === "rename"}
                className="bg-primary hover:bg-primary/90 text-white"
                data-testid="fm-rename-submit-btn"
              >
                {busy === "rename" && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Kaydet
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="bg-card border-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-[family-name:var(--font-heading)]">
              <span className="font-mono">{deleteTarget?.name}</span> silinecek
            </AlertDialogTitle>
            <AlertDialogDescription className="text-zinc-500">
              {deleteTarget?.type === "dir" ? "Klasör ve İÇİNDEKİ TÜM dosyalar kalıcı olarak silinir." : "Dosya kalıcı olarak silinir."} Bu işlem geri alınamaz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 bg-transparent">İptal</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deleteTarget) return;
                await jsonAction({ action: "delete", path: rel(deleteTarget.name) }, `${deleteTarget.name} silindi`, "delete");
                setDeleteTarget(null);
              }}
              disabled={busy === "delete"}
              className="bg-red-600 hover:bg-red-700 text-white"
              data-testid="fm-delete-confirm-btn"
            >
              Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
