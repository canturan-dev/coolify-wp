export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

/** Google OAuth callback — state (CSRF) doğrular, code'u token'a çevirir, refresh_token'ı kaydeder */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const code  = searchParams.get("code");
  const error = searchParams.get("error");
  const state = searchParams.get("state");

  const appUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  const redirectUri = `${appUrl}/api/settings/google-drive/callback`;

  // Callback de oturum + admin gerektirir: state tek başına kullanıcıya/oturuma
  // bağlı olmadığı için, aksi halde Drive hesabını (tüm yedeklerin hedefi) admin
  // olmayan biri de değiştirebilirdi.
  try {
    requirePermission(await requireAuth(), "settings.write");
  } catch (e) {
    if (e instanceof HttpError) {
      return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_error=unauthorized`);
    }
    throw e;
  }

  if (error || !code) {
    return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_error=${encodeURIComponent(error ?? "no_code")}`);
  }

  // ── CSRF state doğrulaması ─────────────────────────────────────────────────
  if (!state) {
    return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_error=csrf_missing`);
  }

  const stateKey = `oauth_state_${state}`;
  const [stateRecord] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, stateKey));

  if (!stateRecord) {
    return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_error=csrf_invalid`);
  }

  const expires = parseInt(stateRecord.value ?? "0");
  // Kullandıktan sonra hemen sil (tek kullanımlık)
  await db.delete(appSettings).where(eq(appSettings.key, stateKey)).catch(() => {});

  if (Date.now() > expires) {
    return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_error=csrf_expired`);
  }
  // ───────────────────────────────────────────────────────────────────────────

  const clientId     = process.env.GOOGLE_CLIENT_ID!;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;

  // Authorization code → access_token + refresh_token
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    console.error("[Drive OAuth] Token exchange failed:", await tokenRes.text());
    return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_error=token_failed`);
  }

  const tokens = await tokenRes.json() as {
    access_token: string;
    refresh_token?: string;
    token_type: string;
  };

  if (!tokens.refresh_token) {
    return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_error=no_refresh_token`);
  }

  // Kullanıcı e-posta adresini al
  const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const userInfo = userRes.ok ? await userRes.json() as { email?: string } : {};

  // DB'ye kaydet
  const oauthData = JSON.stringify({
    type: "oauth",
    refresh_token: tokens.refresh_token,
    client_id: clientId,
    client_secret: clientSecret,
    email: userInfo.email ?? null,
  });

  await db
    .insert(appSettings)
    .values({ key: "google_drive_oauth", value: oauthData, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: oauthData, updatedAt: new Date() },
    });

  return NextResponse.redirect(`${appUrl}/dashboard/settings?drive_connected=1`);
}
