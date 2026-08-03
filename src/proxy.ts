import { NextRequest, NextResponse } from "next/server";

const publicRoutes = ["/login", "/setup", "/api/auth", "/api/setup"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Public route ise geç
  if (publicRoutes.some((route) => pathname.startsWith(route))) {
    // Setup sayfasına gidenler oturum açıksa dashboard'a yönlendir
    if (pathname === "/setup") {
      const sessionCookie =
        request.cookies.get("better-auth.session_token") ??
        request.cookies.get("__Secure-better-auth.session_token");
      if (sessionCookie?.value) {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }
    }
    return NextResponse.next();
  }

  // Session cookie kontrolü
  const sessionCookie =
    request.cookies.get("better-auth.session_token") ??
    request.cookies.get("__Secure-better-auth.session_token");

  if (!sessionCookie?.value) {
    const loginUrl = new URL("/login", request.url);
    // Dashboard'dan geliyorsa callbackUrl ekle
    if (pathname.startsWith("/dashboard")) {
      loginUrl.searchParams.set("callbackUrl", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg).*)"],
};
