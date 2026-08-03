/**
 * Denetim günlüğü (audit / activity log).
 * Her yazma işleminde `logActivity()` çağrılır — kim, ne yaptı, hangi kaynağa,
 * ne zaman ve hangi IP'den. UI'da "Aktivite" sayfasında listelenir.
 */
import { db } from "@/lib/db";
import { activityLog } from "@/lib/db/schema";
import { randomBytes } from "crypto";
import type { AuthContext } from "@/lib/rbac";
import { desc, lt } from "drizzle-orm";

export type ActivityStatus = "success" | "failed";

export interface LogActivityInput {
  ctx: AuthContext | null;
  action: string;                   // "site.create", "wp.plugin.update", ...
  targetType?: string;              // "site", "backup", "service", "user", ...
  targetId?: string;
  targetLabel?: string;
  status?: ActivityStatus;
  details?: string;
}

export async function logActivity(input: LogActivityInput): Promise<void> {
  try {
    await db.insert(activityLog).values({
      id: randomBytes(16).toString("hex"),
      userId: input.ctx?.userId ?? null,
      userEmail: input.ctx?.email ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      targetLabel: input.targetLabel ?? null,
      status: input.status ?? "success",
      details: input.details ?? null,
      ipAddress: input.ctx?.ipAddress ?? null,
      createdAt: new Date(),
    });
  } catch (err) {
    // Log yazımı akışı kesmemeli
    console.error("[activity] log yazımı başarısız:", err);
  }
}

export async function getRecentActivity(limit = 100) {
  return db.select().from(activityLog).orderBy(desc(activityLog.createdAt)).limit(limit);
}

/** Denetim kaydı süresiz büyümesin diye eski kayıtları temizler */
export async function pruneOldActivity(keepDays = 90): Promise<number> {
  const cutoff = new Date(Date.now() - keepDays * 24 * 60 * 60 * 1000);
  const deleted = await db.delete(activityLog).where(lt(activityLog.createdAt, cutoff)).returning({ id: activityLog.id });
  return deleted.length;
}
