/**
 * Toplu güncelleme — tüm siteler için WP core/plugin/theme güncellemelerini
 * tek panelden gösterir ve tetikler.
 *
 * GET  → her site için { core, plugins, themes } özet sayıları (SSH ile paralel wp-cli çağrıları)
 * POST → { siteIds?: string[], type: "core"|"plugins"|"themes"|"all" } — belirtilen siteleri günceller
 */
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { runWpCliJsonForSite, runWpCliForSite } from "@/lib/site-wp-cli";
import { inArray } from "drizzle-orm";
import { logActivity } from "@/lib/activity";

interface SiteUpdateSummary {
  siteId: string;
  domain: string;
  name: string;
  core: number;
  plugins: number;
  themes: number;
  error?: string;
}

export async function GET() {
  try {
    await requireAuth();
    const sites = await db.select().from(wpSite);
    const results = await Promise.allSettled(sites.map(async (s): Promise<SiteUpdateSummary> => {
      try {
        const [core, plugins, themes] = await Promise.all([
          runWpCliJsonForSite<Array<unknown>>(s, ["core", "check-update"]).catch(() => null),
          runWpCliJsonForSite<Array<unknown>>(s, ["plugin", "list", "--update=available", "--fields=name,version,update_version"]),
          runWpCliJsonForSite<Array<unknown>>(s, ["theme", "list", "--update=available", "--fields=name,version,update_version"]),
        ]);
        return {
          siteId: s.id, domain: s.domain, name: s.name,
          core: Array.isArray(core) ? core.length : 0,
          plugins: Array.isArray(plugins) ? plugins.length : 0,
          themes: Array.isArray(themes) ? themes.length : 0,
        };
      } catch (err) {
        return {
          siteId: s.id, domain: s.domain, name: s.name,
          core: 0, plugins: 0, themes: 0,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }));

    const summary = results.map((r, i) =>
      r.status === "fulfilled" ? r.value : {
        siteId: sites[i].id, domain: sites[i].domain, name: sites[i].name,
        core: 0, plugins: 0, themes: 0,
        error: r.reason instanceof Error ? r.reason.message : String(r.reason),
      }
    );

    return NextResponse.json(summary);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "site.write");
    const { siteIds, type } = (await req.json()) as {
      siteIds?: string[];
      type: "core" | "plugins" | "themes" | "all";
    };
    // Geçersiz type'ta hiçbir komut çalışmadan her site "başarılı" raporlanıp loglanıyordu
    if (!["core", "plugins", "themes", "all"].includes(type)) {
      return NextResponse.json({ error: "Geçersiz güncelleme türü" }, { status: 400 });
    }
    if (siteIds !== undefined && (!Array.isArray(siteIds) || siteIds.some((s) => typeof s !== "string"))) {
      return NextResponse.json({ error: "Geçersiz siteIds" }, { status: 400 });
    }

    const sites = siteIds && siteIds.length > 0
      ? await db.select().from(wpSite).where(inArray(wpSite.id, siteIds))
      : await db.select().from(wpSite);

    const results = await Promise.allSettled(sites.map(async (s) => {
      const cmds: string[][] = [];
      if (type === "core" || type === "all") cmds.push(["core", "update"]);
      if (type === "plugins" || type === "all") cmds.push(["plugin", "update", "--all"]);
      if (type === "themes" || type === "all") cmds.push(["theme", "update", "--all"]);
      const outputs: string[] = [];
      for (const c of cmds) {
        const r = await runWpCliForSite(s, c);
        outputs.push(`$ wp ${c.join(" ")}\n${(r.stdout || "") + (r.stderr || "")}`);
        if (r.code !== 0 && r.code !== null) {
          throw new Error(`${c.join(" ")}: ${(r.stderr || r.stdout).slice(0, 200)}`);
        }
      }
      await logActivity({
        ctx, action: `bulk.update.${type}`, targetType: "site",
        targetId: s.id, targetLabel: s.domain, status: "success",
      });
      return { siteId: s.id, domain: s.domain, ok: true, output: outputs.join("\n\n") };
    }));

    const report = results.map((r, i) => r.status === "fulfilled" ? r.value : {
      siteId: sites[i].id, domain: sites[i].domain, ok: false,
      error: r.reason instanceof Error ? r.reason.message : String(r.reason),
    });

    return NextResponse.json({ ok: true, report });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
