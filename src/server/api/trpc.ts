import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { authenticateApiToken, validateWebSession } from "../auth";
import { db } from "../db";
import { LoginRateLimitError } from "../rate-limit";
import { SESSION_COOKIE, verifySessionToken } from "../session-token";

export async function createTRPCContext({ headers, responseHeaders = new Headers() }: {
  headers: Headers;
  responseHeaders?: Headers;
}) {
  const authorization = headers.get("authorization");
  const cookie = headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]*)`))?.[1];
  const sessionToken = await verifySessionToken(cookie);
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
      message: error.code === "INTERNAL_SERVER_ERROR" ? "Something went wrong." : shape.message,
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
