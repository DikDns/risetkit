import { createHash, randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { createTRPCRouter, webOnlyProcedure } from "@/server/api/trpc";
import { writeAuditLog } from "@/server/audit";
import { getIdleTimeoutMinutes } from "@/server/auth";
import {
  accessLogs,
  apiTokens,
  appSettings,
  researches,
  users,
  zoteroConnections,
} from "@/server/db/schema";
import { hashClientIp } from "@/server/rate-limit";

const API_TOKEN_SECRET_BYTES = 20;
const API_TOKEN_PREFIX_LENGTH = 10;
const MAX_AUDIT_LOG_ROWS = 500;
const TOKEN_LABEL_MAX_LENGTH = 80;
const ALLOWED_IDLE_TIMEOUT_MINUTES = [0, 15, 30, 60] as const;

const setIdleTimeoutInputSchema = z.object({
  minutes: z
    .union([
      z.literal(ALLOWED_IDLE_TIMEOUT_MINUTES[0]),
      z.literal(ALLOWED_IDLE_TIMEOUT_MINUTES[1]),
      z.literal(ALLOWED_IDLE_TIMEOUT_MINUTES[2]),
      z.literal(ALLOWED_IDLE_TIMEOUT_MINUTES[3]),
    ])
    .nullable(),
});

const setOnboardingDismissedInputSchema = z.object({
  dismissed: z.boolean(),
});

const createTokenInputSchema = z.object({
  label: z.string().trim().min(1, "Token label is required.").max(TOKEN_LABEL_MAX_LENGTH),
});

const tokenIdInputSchema = z.object({
  id: z.string().min(1),
});

const listAuditLogsInputSchema = z
  .object({
    limit: z.number().int().min(1).max(MAX_AUDIT_LOG_ROWS).default(MAX_AUDIT_LOG_ROWS),
  })
  .default({ limit: MAX_AUDIT_LOG_ROWS });

function generateApiTokenMaterial() {
  const token = `rsk_${randomBytes(API_TOKEN_SECRET_BYTES).toString("hex")}`;
  const tokenPrefix = token.slice(0, API_TOKEN_PREFIX_LENGTH);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  return { token, tokenPrefix, tokenHash };
}

function setNoStoreHeader(headers: Headers) {
  headers.set("Cache-Control", "no-store");
}

const safeTokenColumns = {
  id: apiTokens.id,
  label: apiTokens.label,
  tokenPrefix: apiTokens.tokenPrefix,
  lastUsedAt: apiTokens.lastUsedAt,
  revokedAt: apiTokens.revokedAt,
  createdAt: apiTokens.createdAt,
};

export const securityRouter = createTRPCRouter({
  getOverview: webOnlyProcedure.query(async ({ ctx }) => {
    const [
      [user],
      idleTimeoutMinutes,
      [onboardingSetting],
      activeTokenCount,
      usedActiveTokenCount,
      zoteroConnectionCount,
      researchCount,
    ] = await Promise.all([
      ctx.db
        .select({ passwordChangedAt: users.passwordChangedAt })
        .from(users)
        .where(eq(users.id, ctx.auth.userId))
        .limit(1),
      getIdleTimeoutMinutes(),
      ctx.db
        .select({ value: appSettings.value })
        .from(appSettings)
        .where(eq(appSettings.key, "onboardingDismissed"))
        .limit(1),
      ctx.db.$count(
        apiTokens,
        and(eq(apiTokens.userId, ctx.auth.userId), isNull(apiTokens.revokedAt)),
      ),
      ctx.db.$count(
        apiTokens,
        and(
          eq(apiTokens.userId, ctx.auth.userId),
          isNull(apiTokens.revokedAt),
          isNotNull(apiTokens.lastUsedAt),
        ),
      ),
      ctx.db.$count(zoteroConnections, eq(zoteroConnections.userId, ctx.auth.userId)),
      ctx.db.$count(researches),
    ]);

    return {
      passwordChangedAt: user?.passwordChangedAt ?? null,
      idleTimeoutMinutes,
      onboardingDismissed: onboardingSetting?.value === true,
      activeTokenCount,
      zoteroConnected: zoteroConnectionCount > 0,
      researchCount,
      anyTokenUsed: usedActiveTokenCount > 0,
    };
  }),

  setIdleTimeout: webOnlyProcedure
    .input(setIdleTimeoutInputSchema)
    .mutation(async ({ ctx, input }) => {
      const normalizedMinutes = input.minutes ?? 0;
      const now = new Date();
      await ctx.db
        .insert(appSettings)
        .values({ key: "idleTimeoutMinutes", value: normalizedMinutes, updatedAt: now })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: normalizedMinutes, updatedAt: now },
        });
      return { idleTimeoutMinutes: normalizedMinutes };
    }),

  setOnboardingDismissed: webOnlyProcedure
    .input(setOnboardingDismissedInputSchema)
    .mutation(async ({ ctx, input }) => {
      const now = new Date();
      await ctx.db
        .insert(appSettings)
        .values({ key: "onboardingDismissed", value: input.dismissed, updatedAt: now })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: input.dismissed, updatedAt: now },
        });
      return { onboardingDismissed: input.dismissed };
    }),

  listTokens: webOnlyProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select(safeTokenColumns)
      .from(apiTokens)
      .where(eq(apiTokens.userId, ctx.auth.userId))
      .orderBy(desc(apiTokens.createdAt));
  }),

  createToken: webOnlyProcedure.input(createTokenInputSchema).mutation(async ({ ctx, input }) => {
    const { token, tokenPrefix, tokenHash } = generateApiTokenMaterial();
    const ipHash = hashClientIp(ctx.headers);

    const created = await ctx.db.transaction(
      async (tx) => {
        const [inserted] = await tx
          .insert(apiTokens)
          .values({
            userId: ctx.auth.userId,
            label: input.label,
            tokenPrefix,
            tokenHash,
          })
          .returning(safeTokenColumns);

        await writeAuditLog(
          {
            actorType: "web_session",
            action: "token_created",
            userId: ctx.auth.userId,
            tokenPrefix,
            ipHash,
            target: { type: "token", id: inserted.id },
          },
          tx,
        );
        return inserted;
      },
      { behavior: "immediate" },
    );

    setNoStoreHeader(ctx.responseHeaders);
    return { ...created, token };
  }),

  rotateToken: webOnlyProcedure.input(tokenIdInputSchema).mutation(async ({ ctx, input }) => {
    const { token, tokenPrefix, tokenHash } = generateApiTokenMaterial();
    const ipHash = hashClientIp(ctx.headers);

    const rotated = await ctx.db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select({
            id: apiTokens.id,
            label: apiTokens.label,
            revokedAt: apiTokens.revokedAt,
          })
          .from(apiTokens)
          .where(and(eq(apiTokens.id, input.id), eq(apiTokens.userId, ctx.auth.userId)))
          .limit(1);

        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND", message: "API token not found." });
        }
        if (existing.revokedAt !== null) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot rotate a revoked API token.",
          });
        }

        const now = new Date();
        await tx
          .update(apiTokens)
          .set({ revokedAt: now })
          .where(and(eq(apiTokens.id, existing.id), isNull(apiTokens.revokedAt)));

        const [replacement] = await tx
          .insert(apiTokens)
          .values({
            userId: ctx.auth.userId,
            label: existing.label,
            tokenPrefix,
            tokenHash,
          })
          .returning(safeTokenColumns);

        await writeAuditLog(
          {
            actorType: "web_session",
            action: "token_rotated",
            userId: ctx.auth.userId,
            tokenPrefix,
            ipHash,
            target: { type: "token", id: replacement.id },
          },
          tx,
        );

        return { replacement, revokedTokenId: existing.id };
      },
      { behavior: "immediate" },
    );

    setNoStoreHeader(ctx.responseHeaders);
    return {
      ...rotated.replacement,
      token,
      revokedTokenId: rotated.revokedTokenId,
    };
  }),

  revokeToken: webOnlyProcedure.input(tokenIdInputSchema).mutation(async ({ ctx, input }) => {
    const ipHash = hashClientIp(ctx.headers);

    return ctx.db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select(safeTokenColumns)
          .from(apiTokens)
          .where(and(eq(apiTokens.id, input.id), eq(apiTokens.userId, ctx.auth.userId)))
          .limit(1);

        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND", message: "API token not found." });
        }
        if (existing.revokedAt !== null) {
          return existing;
        }

        const [revoked] = await tx
          .update(apiTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(apiTokens.id, existing.id), isNull(apiTokens.revokedAt)))
          .returning(safeTokenColumns);

        await writeAuditLog(
          {
            actorType: "web_session",
            action: "token_revoked",
            userId: ctx.auth.userId,
            tokenPrefix: existing.tokenPrefix,
            ipHash,
            target: { type: "token", id: existing.id },
          },
          tx,
        );

        return revoked;
      },
      { behavior: "immediate" },
    );
  }),

  listAuditLogs: webOnlyProcedure.input(listAuditLogsInputSchema).query(async ({ ctx, input }) => {
    return ctx.db
      .select({
        id: accessLogs.id,
        userId: accessLogs.userId,
        actorType: accessLogs.actorType,
        tokenPrefix: accessLogs.tokenPrefix,
        action: accessLogs.action,
        target: accessLogs.target,
        createdAt: accessLogs.createdAt,
      })
      .from(accessLogs)
      .orderBy(desc(accessLogs.createdAt), sql`rowid DESC`)
      .limit(input.limit);
  }),
});
