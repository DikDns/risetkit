import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/server/session-token";

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  let response = NextResponse.next();
  if (pathname !== "/login" && !pathname.startsWith("/api/") && pathname !== "/api") {
    const cookie = request.cookies.get(SESSION_COOKIE)?.value;
    const session = await verifySessionToken(cookie);
    if (pathname === "/" || !session) {
      const destination = new URL(session ? "/dashboard" : "/login", request.url);
      if (pathname !== "/") {
        if (cookie) destination.searchParams.set("locked", "1");
        destination.searchParams.set("next", pathname + search);
      }
      response = NextResponse.redirect(destination);
    }
  }
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = {
  matcher: ["/", "/login", "/dashboard/:path*", "/research/:path*", "/library/:path*", "/settings/:path*", "/api/:path*"],
};
