import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "@/server/api/root";
import { createTRPCContext } from "@/server/api/trpc";
import { sessionCookie } from "@/server/session-token";

export const runtime = "nodejs";

function handler(request: Request) {
  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  let refreshedCookie: string | undefined;
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: request,
    router: appRouter,
    async createContext() {
      const ctx = await createTRPCContext({ headers: request.headers, responseHeaders });
      const token = ctx.sessionToken;
      const now = Date.now();
      if (ctx.auth?.type === "web_session" && token && now - token.lastActivity > 60_000 && now < token.exp * 1000) {
        refreshedCookie = await sessionCookie({ ...token, lastActivity: now });
      }
      return ctx;
    },
    responseMeta() {
      if (refreshedCookie && !responseHeaders.has("Set-Cookie")) responseHeaders.set("Set-Cookie", refreshedCookie);
      return { headers: responseHeaders };
    },
  });
}

export { handler as GET, handler as POST };
