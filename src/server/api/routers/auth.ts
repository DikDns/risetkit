import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { writeAuditLog } from "../../audit";
import { getIdleTimeoutMinutes } from "../../auth";
import { users } from "../../db/schema";
import { hashPassword, passwordMaxLength, verifyPassword } from "../../password";
import { getLoginLock, hashClientIp, LoginRateLimitError, recordLoginFailure, resetLoginFailures } from "../../rate-limit";
import { createSessionToken, sessionCookie } from "../../session-token";
import { createTRPCRouter, publicProcedure, webOnlyProcedure } from "../trpc";

const passwordInput = z.string().min(1).max(passwordMaxLength);
const invalidCredentials = () => new TRPCError({ code: "UNAUTHORIZED", message: "Email or password is incorrect." });

export const authRouter = createTRPCRouter({
  login: publicProcedure.input(z.object({ email: z.string().trim().email().toLowerCase(), password: passwordInput }))
    .mutation(async ({ ctx, input }) => {
      const ipHash = hashClientIp(ctx.headers);
      const rateLimited = async (until: Date) => {
        await writeAuditLog({ actorType: "anonymous", action: "login_rate_limited", ipHash });
        const cause = new LoginRateLimitError(until);
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: cause.message, cause });
      };

      const lock = await getLoginLock(ipHash);
      if (lock) return rateLimited(lock);
      const [user] = await ctx.db.select().from(users).where(eq(users.email, input.email)).limit(1);
      if (!(await verifyPassword(input.password, user?.passwordHash)) || !user) {
        const until = await recordLoginFailure(ipHash);
        await writeAuditLog({ actorType: "anonymous", action: "login_failed", ipHash });
        if (until) return rateLimited(until);
        throw invalidCredentials();
      }

      const until = await resetLoginFailures(ipHash);
      if (until) return rateLimited(until);
      const token = createSessionToken({ userId: user.id, email: user.email, sv: user.sessionVersion });
      const idleTimeoutMinutes = await getIdleTimeoutMinutes();
      await writeAuditLog({ actorType: "web_session", action: "login_success", userId: user.id, ipHash });
      ctx.responseHeaders.set("Set-Cookie", await sessionCookie(token));
      return { userId: user.id, email: user.email, sv: token.sv, lastActivity: token.lastActivity, idleTimeoutMinutes };
    }),

  logout: publicProcedure.mutation(async ({ ctx }) => {
    ctx.responseHeaders.set("Set-Cookie", await sessionCookie(null));
    if (ctx.sessionToken) {
      const [user] = await ctx.db.select({ id: users.id }).from(users)
        .where(and(eq(users.id, ctx.sessionToken.userId), eq(users.sessionVersion, ctx.sessionToken.sv))).limit(1);
      await writeAuditLog({
        actorType: user ? "web_session" : "anonymous", action: "session_locked",
        userId: user?.id, ipHash: hashClientIp(ctx.headers),
      });
    }
    return { ok: true };
  }),

  ping: webOnlyProcedure.mutation(() => ({ ok: true })),

  me: webOnlyProcedure.query(({ ctx }) => {
    const { userId, email, sv, lastActivity, idleTimeoutMinutes } = ctx.auth;
    return { userId, email, sv, lastActivity, idleTimeoutMinutes };
  }),

  changePassword: webOnlyProcedure.input(z.object({ currentPassword: passwordInput, newPassword: passwordInput }))
    .mutation(async ({ ctx, input }) => {
      const [user] = await ctx.db.select().from(users).where(eq(users.id, ctx.auth.userId)).limit(1);
      if (!(await verifyPassword(input.currentPassword, user?.passwordHash))) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Current password is incorrect." });
      }
      const passwordHash = await hashPassword(input.newPassword);
      const ipHash = hashClientIp(ctx.headers);
      const changed = await ctx.db.transaction(async (tx) => {
        const [updated] = await tx.update(users).set({
          passwordHash, passwordChangedAt: new Date(), sessionVersion: sql`${users.sessionVersion} + 1`,
        }).where(and(eq(users.id, ctx.auth.userId), eq(users.sessionVersion, ctx.auth.sv)))
          .returning({ id: users.id, email: users.email, sessionVersion: users.sessionVersion });
        if (!updated) throw new TRPCError({ code: "UNAUTHORIZED" });
        await writeAuditLog({ actorType: "web_session", action: "password_changed", userId: updated.id, ipHash }, tx);
        return updated;
      });
      const token = createSessionToken({ userId: changed.id, email: changed.email, sv: changed.sessionVersion });
      ctx.responseHeaders.set("Set-Cookie", await sessionCookie(token));
      return { ok: true };
    }),
});
