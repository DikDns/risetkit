import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "@/server/api/root";
import { createTRPCContext } from "@/server/api/trpc";
import { sessionCookie, type SessionToken } from "@/server/session-token";

export const runtime = "nodejs";

const TRPC_ENDPOINT = "/api/trpc";
const SESSION_REFRESH_INTERVAL_MS = 60_000;
const MS_PER_SECOND = 1_000;

function shouldRefreshSessionCookie(token: SessionToken, now: number): boolean {
  return now - token.lastActivity > SESSION_REFRESH_INTERVAL_MS && now < token.exp * MS_PER_SECOND;
}

function handler(request: Request) {
  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  let refreshedCookie: string | undefined;

  return fetchRequestHandler({
    endpoint: TRPC_ENDPOINT,
    req: request,
    router: appRouter,
    async createContext() {
      const ctx = await createTRPCContext({ headers: request.headers, responseHeaders });
      const now = Date.now();
      if (ctx.auth?.type === "web_session" && ctx.sessionToken && shouldRefreshSessionCookie(ctx.sessionToken, now)) {
        refreshedCookie = await sessionCookie({ ...ctx.sessionToken, lastActivity: now });
      }
      return ctx;
    },
    responseMeta() {
      if (refreshedCookie && !responseHeaders.has("Set-Cookie")) {
        responseHeaders.set("Set-Cookie", refreshedCookie);
      }
      return { headers: responseHeaders };
    },
  });
}

export { handler as GET, handler as POST };
