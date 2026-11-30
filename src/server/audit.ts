import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { accessLogs, auditActions, auditActors } from "./db/schema";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const entityId = /^[a-zA-Z0-9_-]{1,64}$/;
const auditEvent = z.object({
  actorType: z.enum(auditActors),
  action: z.enum(auditActions),
  userId: z.string().regex(entityId).optional(),
  tokenPrefix: z.string().regex(/^rsk_[a-f0-9]{6}$/).optional(),
  ipHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  target: z.object({
    type: z.enum(["user", "token", "research", "paper", "reference", "advisingNote", "advisingAction"]),
    id: z.string().regex(entityId),
  }).optional(),
});

export async function writeAuditLog(event: z.input<typeof auditEvent>, tx?: Transaction) {
  const { target, ...metadata } = auditEvent.parse(event);
  const executor = tx ?? db;
  const insert = executor.insert(accessLogs).values({ ...metadata, target: target && `${target.type}:${target.id}` });
  const prune = executor.delete(accessLogs).where(sql`
    (SELECT COUNT(*) FROM ${accessLogs}) > 550 AND rowid IN (
      SELECT rowid FROM ${accessLogs} ORDER BY ${accessLogs.createdAt} DESC, rowid DESC LIMIT -1 OFFSET 500
    )
  `);

  if (tx) {
    await insert;
    await prune;
  } else {
    await db.batch([insert, prune]);
  }
}
