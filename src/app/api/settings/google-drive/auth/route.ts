export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";

/** Kullanıcıyı Google OAuth onay ekranına yönlendirir.
 *  CSRF koruması: random state üretilir, DB'ye 10 dk TTL ile kaydedilir.
 *  Callback'te state doğrulanır.
 */
export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });

  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json(
      { error: "GOOGLE_CLIENT_ID env değişkeni tanımlı değil" },
      { status: 500 }
    );
  }

  const appUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  const redirectUri = `${appUrl}/api/settings/google-drive/callback`;

  // CSRF state: random UUID → DB'ye 10 dakika TTL ile kaydet
  const state = crypto.randomUUID();
  const expires = Date.now() + 10 * 60 * 1000;
  await db
    .insert(appSettings)
    .values({ key: `oauth_state_${state}`, value: String(expires), updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: String(expires), updatedAt: new Date() },
    });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
    state,
  });

  return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}
