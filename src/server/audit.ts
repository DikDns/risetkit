import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { accessLogs, auditActions, auditActors } from "@/server/db/schema";

const AUDIT_LOG_MAX_ROWS = 500;
const AUDIT_LOG_PRUNE_THRESHOLD = 550;
const ENTITY_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const TOKEN_PREFIX_PATTERN = /^rsk_[a-f0-9]{6}$/;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/;
const AUDIT_TARGET_TYPES = [
  "user",
  "token",
  "research",
  "paper",
  "reference",
  "advisingNote",
  "advisingAction",
] as const;

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const auditEventSchema = z.object({
  actorType: z.enum(auditActors),
  action: z.enum(auditActions),
  userId: z.string().regex(ENTITY_ID_PATTERN).optional(),
  tokenPrefix: z.string().regex(TOKEN_PREFIX_PATTERN).optional(),
  ipHash: z.string().regex(SHA256_HEX_PATTERN).optional(),
  target: z.object({
    type: z.enum(AUDIT_TARGET_TYPES),
    id: z.string().regex(ENTITY_ID_PATTERN),
  }).optional(),
});

export async function writeAuditLog(event: z.input<typeof auditEventSchema>, tx?: DbTransaction) {
  const { target, ...metadata } = auditEventSchema.parse(event);
  const executor = tx ?? db;
  const insert = executor.insert(accessLogs).values({
    ...metadata,
    target: target && `${target.type}:${target.id}`,
  });
  const prune = executor.delete(accessLogs).where(sql`
    (SELECT COUNT(*) FROM ${accessLogs}) > ${AUDIT_LOG_PRUNE_THRESHOLD} AND rowid IN (
      SELECT rowid FROM ${accessLogs}
      ORDER BY ${accessLogs.createdAt} DESC, rowid DESC
      LIMIT -1 OFFSET ${AUDIT_LOG_MAX_ROWS}
    )
  `);

  if (tx) {
    await insert;
    await prune;
  } else {
    await db.batch([insert, prune]);
  }
}
