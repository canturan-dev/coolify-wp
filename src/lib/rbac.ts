/**
 * Rol tabanlı erişim kontrolü (RBAC).
 * Roller:
 *   - admin     → tüm işlemler (yazma dahil), ayarlar, kullanıcı yönetimi, sistem
 *   - operator  → site içeriği ve yönetimi (yazma), yedek, migration; ayar/user değiştiremez
 *   - viewer    → sadece okuma
 *
 * Kullanım (server-side):
 *   const ctx = await requireAuth();                // { userId, email, role }
 *   requireRole(ctx, "admin");                      // yetkisizse 403 fırlatır
 *   requirePermission(ctx, "site.write");           // eşdeğer, action bazlı
 */
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export type Role = "admin" | "operator" | "viewer";

export interface AuthContext {
  userId: string;
  email: string;
  role: Role;
  ipAddress: string | null;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Session'ı doğrular ve role'ünü DB'den okur. Yetkisiz ise 401 fırlatır. */
export async function requireAuth(): Promise<AuthContext> {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  if (!session) throw new HttpError(401, "Yetkisiz");

  const [row] = await db
    .select({ role: user.role, email: user.email })
    .from(user)
    .where(eq(user.id, session.user.id))
    .limit(1);
  // Kullanıcı silinmiş ama session (cookie cache) hâlâ geçerli → yetki verme.
  // Önceden rol "operator"a düşüyordu; silinen kullanıcı yazma yetkisini koruyordu.
  if (!row) throw new HttpError(401, "Yetkisiz");

  return {
    userId: session.user.id,
    email: row.email,
    role: row.role as Role,
    // x-forwarded-for "istemci, proxy1, proxy2" listesi olabilir — ilk değer istemci IP'si
    ipAddress: hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || hdrs.get("x-real-ip") || null,
  };
}

/** Verilen rol, en az istenen role sahip mi? */
export function roleAtLeast(current: Role, required: Role): boolean {
  const order: Record<Role, number> = { viewer: 0, operator: 1, admin: 2 };
  return order[current] >= order[required];
}

/** En az istenen rolde değilse 403 fırlatır. */
export function requireRole(ctx: AuthContext, min: Role): void {
  if (!roleAtLeast(ctx.role, min)) {
    throw new HttpError(403, `Bu işlem için '${min}' yetkisi gerekli`);
  }
}

/** Action bazlı yetkilendirme haritası. */
const PERMISSION_MAP: Record<string, Role> = {
  // Okuma — herkese açık (viewer)
  "read": "viewer",
  // Yazma — site içeriği (operator)
  "site.write": "operator",
  "backup.write": "operator",
  "monitor.write": "operator",
  "service.restart": "operator",
  "migration.run": "operator",
  "security.scan": "operator",
  // Yönetimsel — sadece admin
  "user.write": "admin",
  "settings.write": "admin",
  "role.write": "admin",
  "notification.write": "admin",
  "security.settings.write": "admin",
};

export function requirePermission(ctx: AuthContext, action: keyof typeof PERMISSION_MAP): void {
  const need = PERMISSION_MAP[action];
  if (!need) throw new HttpError(500, `Bilinmeyen izin: ${action}`);
  requireRole(ctx, need);
}
