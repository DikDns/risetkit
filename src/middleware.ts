import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/server/session-token";

const ROOT_PATH = "/";
const LOGIN_PATH = "/login";
const DASHBOARD_PATH = "/dashboard";
const API_PREFIX = "/api";
const ROBOTS_NOINDEX_HEADER = "noindex, nofollow";

function isPublicOrApiRoute(pathname: string): boolean {
  return pathname === LOGIN_PATH || pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`);
}

function buildRedirectUrl(request: NextRequest, hasValidSession: boolean, hasCookie: boolean): URL {
  const { pathname, search } = request.nextUrl;
  const destination = new URL(hasValidSession ? DASHBOARD_PATH : LOGIN_PATH, request.url);
  if (pathname !== ROOT_PATH) {
    if (hasCookie) destination.searchParams.set("locked", "1");
    destination.searchParams.set("next", pathname + search);
  }
  return destination;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  let response = NextResponse.next();

  if (!isPublicOrApiRoute(pathname)) {
    const cookie = request.cookies.get(SESSION_COOKIE)?.value;
    const session = await verifySessionToken(cookie);
    if (pathname === ROOT_PATH || !session) {
      response = NextResponse.redirect(buildRedirectUrl(request, Boolean(session), Boolean(cookie)));
    }
  }

  response.headers.set("X-Robots-Tag", ROBOTS_NOINDEX_HEADER);
  return response;
}

export const config = {
  matcher: ["/", "/login", "/dashboard/:path*", "/research/:path*", "/library/:path*", "/settings/:path*", "/api/:path*"],
};
