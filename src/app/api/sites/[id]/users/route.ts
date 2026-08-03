export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { runWpCliJsonForSite } from "@/lib/site-wp-cli";

interface WpUser {
  ID: string;
  user_login: string;
  display_name: string;
  user_email: string;
  roles: string;
}

/** GET — WordPress kullanıcı listesi */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });

  const { id } = await params;
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });
  if (!site.coolifyServiceId)
    return NextResponse.json({ error: "Coolify servis ID yok" }, { status: 400 });

  const users = await runWpCliJsonForSite<WpUser[]>(site, [
    "user",
    "list",
    "--fields=ID,user_login,display_name,user_email,roles",
  ]);

  return NextResponse.json(users ?? []);
}
