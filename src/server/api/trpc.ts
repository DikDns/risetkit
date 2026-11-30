import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { authenticateApiToken, validateWebSession } from "@/server/auth";
import { db } from "@/server/db";
import { LoginRateLimitError } from "@/server/rate-limit";
import { SESSION_COOKIE, verifySessionToken } from "@/server/session-token";

const SESSION_COOKIE_PATTERN = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]*)`);
const INTERNAL_ERROR_MESSAGE = "Something went wrong.";

function extractSessionCookie(headers: Headers): string | undefined {
  return headers.get("cookie")?.match(SESSION_COOKIE_PATTERN)?.[1];
}

export async function createTRPCContext({ headers, responseHeaders = new Headers() }: {
  headers: Headers;
  responseHeaders?: Headers;
}) {
  const authorization = headers.get("authorization");
  const sessionToken = await verifySessionToken(extractSessionCookie(headers));
  const apiAuth = authorization ? await authenticateApiToken(authorization) : null;
  const webSession = apiAuth ? null : await validateWebSession(sessionToken);
  const auth = apiAuth ?? (webSession && { type: "web_session" as const, ...webSession });

  return { db, headers, responseHeaders, auth, sessionToken };
}

const t = initTRPC.context<typeof createTRPCContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      message: error.code === "INTERNAL_SERVER_ERROR" ? INTERNAL_ERROR_MESSAGE : shape.message,
      data: {
        ...shape.data,
        stack: undefined,
        retryAfterSeconds: error.cause instanceof LoginRateLimitError ? error.cause.retryAfterSeconds : undefined,
      },
    };
  },
});

export const createTRPCRouter = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.auth) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { auth: ctx.auth } });
});
export const webOnlyProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.auth.type !== "web_session") throw new TRPCError({ code: "FORBIDDEN" });
  return next({ ctx: { auth: ctx.auth } });
});
