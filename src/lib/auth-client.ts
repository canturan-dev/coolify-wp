import { createAuthClient } from "better-auth/react";

// Önizleme ortamında tarayıcının gerçek origin'i, ortam değişkenlerinden
// tahmin edilen domain'den farklı olabilir (platform birden fazla preview
// domain alias'ı kullanabiliyor). Cross-origin fetch + CSP "connect-src 'self'"
// engeline takılmamak için client tarafında her zaman mevcut sayfa origin'i
// kullanılıyor; sadece sunucu tarafı (SSR) render için env değişkenine düşülüyor.
export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : process.env.NEXT_PUBLIC_APP_URL,
});

export const { signIn, signOut, signUp, useSession } = authClient;
