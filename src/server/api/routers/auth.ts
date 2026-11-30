import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { createTRPCRouter, publicProcedure, webOnlyProcedure } from "@/server/api/trpc";
import { writeAuditLog } from "@/server/audit";
import { getIdleTimeoutMinutes } from "@/server/auth";
import { users } from "@/server/db/schema";
import { hashPassword, passwordMaxLength, verifyPassword } from "@/server/password";
import {
  getLoginLock,
  hashClientIp,
  LoginRateLimitError,
  recordLoginFailure,
  resetLoginFailures,
} from "@/server/rate-limit";
import { createSessionToken, sessionCookie } from "@/server/session-token";

const INVALID_CREDENTIALS_MESSAGE = "Email or password is incorrect.";
const INVALID_CURRENT_PASSWORD_MESSAGE = "Current password is incorrect.";

const passwordInputSchema = z.string().min(1).max(passwordMaxLength);

const loginInputSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: passwordInputSchema,
});

const changePasswordInputSchema = z.object({
  currentPassword: passwordInputSchema,
  newPassword: passwordInputSchema,
});

async function throwRateLimited(ipHash: string, lockedUntil: Date): Promise<never> {
  await writeAuditLog({ actorType: "anonymous", action: "login_rate_limited", ipHash });
  const cause = new LoginRateLimitError(lockedUntil);
  throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: cause.message, cause });
}

async function issueWebSession(
  responseHeaders: Headers,
  user: { id: string; email: string; sessionVersion: number },
) {
  const token = createSessionToken({ userId: user.id, email: user.email, sv: user.sessionVersion });
  responseHeaders.set("Set-Cookie", await sessionCookie(token));
  return token;
}

export const authRouter = createTRPCRouter({
  login: publicProcedure.input(loginInputSchema).mutation(async ({ ctx, input }) => {
    const ipHash = hashClientIp(ctx.headers);
    const activeLock = await getLoginLock(ipHash);
    if (activeLock) return throwRateLimited(ipHash, activeLock);

    const [user] = await ctx.db.select().from(users).where(eq(users.email, input.email)).limit(1);
    const isValidPassword = await verifyPassword(input.password, user?.passwordHash);
    if (!isValidPassword || !user) {
      const lockedUntil = await recordLoginFailure(ipHash);
      await writeAuditLog({ actorType: "anonymous", action: "login_failed", ipHash });
      if (lockedUntil) return throwRateLimited(ipHash, lockedUntil);
      throw new TRPCError({ code: "UNAUTHORIZED", message: INVALID_CREDENTIALS_MESSAGE });
    }

    const lockedUntil = await resetLoginFailures(ipHash);
    if (lockedUntil) return throwRateLimited(ipHash, lockedUntil);

    const idleTimeoutMinutes = await getIdleTimeoutMinutes();
    await writeAuditLog({ actorType: "web_session", action: "login_success", userId: user.id, ipHash });
    const token = await issueWebSession(ctx.responseHeaders, user);
    return {
      userId: user.id,
      email: user.email,
      sv: token.sv,
      lastActivity: token.lastActivity,
      idleTimeoutMinutes,
    };
  }),

  logout: publicProcedure.mutation(async ({ ctx }) => {
    ctx.responseHeaders.set("Set-Cookie", await sessionCookie(null));
    if (ctx.sessionToken) {
      const [user] = await ctx.db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, ctx.sessionToken.userId), eq(users.sessionVersion, ctx.sessionToken.sv)))
        .limit(1);
      await writeAuditLog({
        actorType: user ? "web_session" : "anonymous",
        action: "session_locked",
        userId: user?.id,
        ipHash: hashClientIp(ctx.headers),
      });
    }
    return { ok: true };
  }),

  ping: webOnlyProcedure.mutation(() => ({ ok: true })),

  me: webOnlyProcedure.query(({ ctx }) => {
    const { userId, email, sv, lastActivity, idleTimeoutMinutes } = ctx.auth;
    return { userId, email, sv, lastActivity, idleTimeoutMinutes };
  }),

  changePassword: webOnlyProcedure.input(changePasswordInputSchema).mutation(async ({ ctx, input }) => {
    const [user] = await ctx.db.select().from(users).where(eq(users.id, ctx.auth.userId)).limit(1);
    if (!(await verifyPassword(input.currentPassword, user?.passwordHash))) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: INVALID_CURRENT_PASSWORD_MESSAGE });
    }

    const passwordHash = await hashPassword(input.newPassword);
    const ipHash = hashClientIp(ctx.headers);
    const updatedUser = await ctx.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({
          passwordHash,
          passwordChangedAt: new Date(),
          sessionVersion: sql`${users.sessionVersion} + 1`,
        })
        .where(and(eq(users.id, ctx.auth.userId), eq(users.sessionVersion, ctx.auth.sv)))
        .returning({ id: users.id, email: users.email, sessionVersion: users.sessionVersion });
      if (!updated) throw new TRPCError({ code: "UNAUTHORIZED" });
      await writeAuditLog({ actorType: "web_session", action: "password_changed", userId: updated.id, ipHash }, tx);
      return updated;
    });

    await issueWebSession(ctx.responseHeaders, updatedUser);
    return { ok: true };
  }),
});
