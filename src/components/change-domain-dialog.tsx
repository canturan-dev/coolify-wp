"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Globe, Loader2, ArrowRight, AlertTriangle } from "lucide-react";

interface Props {
  siteId: string;
  currentDomain: string;
  onChanged?: (newDomain: string) => void;
}

/** Mevcut WordPress sitesinin domainini uçtan uca değiştirir (vhost + routing + DB URL'leri) */
export default function ChangeDomainDialog({ siteId, currentDomain, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`/api/sites/${siteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Domain değiştirilemedi");
      toast.success(`Domain güncellendi: ${data.domain}`);
      setOpen(false);
      setValue("");
      onChanged?.(data.domain);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Domain değiştirilemedi");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-7 text-xs border-white/10 text-zinc-400 hover:text-white hover:bg-white/5"
        data-testid="change-domain-btn"
      >
        <Globe className="h-3 w-3 mr-1.5" strokeWidth={1.5} />
        Domain Değiştir
      </Button>

      <Dialog open={open} onOpenChange={(o) => !loading && setOpen(o)}>
        <DialogContent className="max-w-md bg-card border-white/10" data-testid="change-domain-dialog">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-heading)]">Domain Değiştir</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-mono text-zinc-400">{currentDomain}</span>
              <ArrowRight className="h-3.5 w-3.5 text-zinc-600" />
              <span className="font-mono text-blue-400">{value || "yeni-domain.com"}</span>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400 uppercase tracking-wider">Yeni Domain</Label>
              <Input
                placeholder="yeni-domain.com"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
                className="bg-white/5 border-white/10 font-mono"
                data-testid="new-domain-input"
              />
              <p className="text-[11px] text-zinc-600">https:// veya sondaki / otomatik temizlenir.</p>
            </div>
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 space-y-1.5">
              <p className="text-xs font-medium text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} /> Bu işlem şunları yapar:
              </p>
              <ul className="text-[11px] text-zinc-500 list-disc list-inside space-y-0.5">
                <li>Site dosyaları yeni domain dizinine taşınır (OLS vhost güncellenir)</li>
                <li>Veritabanındaki TÜM eski URL&apos;ler yenisiyle değiştirilir (search-replace)</li>
                <li>Traefik yönlendirmesi ve SSL yeni domaine geçirilir</li>
                <li>Yeni domainin DNS&apos;i sunucuya yönlendirilmiş olmalı</li>
                <li>İşlem 1-2 dakika sürebilir, site kısa süre erişilemez olabilir</li>
              </ul>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={loading} onClick={() => setOpen(false)} className="border-white/10 text-zinc-400 hover:text-white hover:bg-white/5" data-testid="change-domain-cancel-btn">
                İptal
              </Button>
              <Button type="submit" disabled={loading || !value.trim()} className="bg-primary hover:bg-primary/90 text-white" data-testid="change-domain-submit-btn">
                {loading ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Taşınıyor... (1-2 dk)</> : "Domaini Değiştir"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
