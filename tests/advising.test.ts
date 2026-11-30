import { randomBytes, randomUUID } from "node:crypto";
import { initTRPC, TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import superjson from "superjson";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  accessLogs,
  advisingActionItems,
  advisingNotes,
  apiTokens,
  appSettings,
  papers,
  researches,
  users,
} from "@/server/db/schema";
import { createSessionToken, sessionCookie } from "@/server/session-token";
import { createTestDatabase } from "./database";

const openTestDatabase = createTestDatabase();
let database: Awaited<ReturnType<typeof openTestDatabase>>;
let cryptoMod: typeof import("@/server/crypto");
let trpcMod: typeof import("@/server/api/trpc");
let researchMod: typeof import("@/server/api/routers/research");
let securityMod: typeof import("@/server/api/routers/security");
let advisingMod: typeof import("@/server/api/routers/advising");

type TRPCContext = Awaited<ReturnType<typeof import("@/server/api/trpc").createTRPCContext>>;

function buildCaller(ctx: TRPCContext) {
  const testRouter = trpcMod.createTRPCRouter({
    research: researchMod.researchRouter,
    security: securityMod.securityRouter,
    advising: advisingMod.advisingRouter,
  });
  const factory = initTRPC
    .context<TRPCContext>()
    .create({
      transformer: superjson,
      errorFormatter({ shape }) {
        return {
          ...shape,
          data: {
            ...shape.data,
            stack: undefined,
            retryAfterSeconds: undefined as number | undefined,
          },
        };
      },
    })
    .createCallerFactory(testRouter);
  return factory(ctx);
}

async function createOwner() {
  const { hashPassword } = await import("@/server/password");
  const [owner] = await database.db
    .insert(users)
    .values({
      name: "Test Owner",
      email: "advising-owner@example.test",
      passwordHash: await hashPassword(randomBytes(24).toString("hex")),
    })
    .returning();
  return owner;
}

async function createWebCaller(owner: typeof users.$inferSelect) {
  const token = createSessionToken({
    userId: owner.id,
    email: owner.email,
    sv: owner.sessionVersion,
  });
  const cookieHeader = (await sessionCookie(token)).split(";", 1)[0];
  const ctx = await trpcMod.createTRPCContext({
    headers: new Headers({
      cookie: cookieHeader,
      "x-real-ip": "192.0.2.30",
    }),
    responseHeaders: new Headers(),
  });
  return buildCaller(ctx);
}

async function createBearerCaller(rawToken: string) {
  const ctx = await trpcMod.createTRPCContext({
    headers: new Headers({
      authorization: `Bearer ${rawToken}`,
      "x-real-ip": "192.0.2.40",
    }),
    responseHeaders: new Headers(),
  });
  return buildCaller(ctx);
}

async function expectTrpcCode(promise: Promise<unknown>, code: TRPCError["code"]) {
  await expect(promise).rejects.toSatisfy(
    (err: unknown) => err instanceof TRPCError && err.code === code,
  );
}

beforeAll(async () => {
  database = await openTestDatabase();
  cryptoMod = await import("@/server/crypto");
  trpcMod = await import("@/server/api/trpc");
  researchMod = await import("@/server/api/routers/research");
  securityMod = await import("@/server/api/routers/security");
  advisingMod = await import("@/server/api/routers/advising");
});

beforeEach(async () => {
  const { db } = database;
  await db.batch([
    db.delete(advisingActionItems),
    db.delete(advisingNotes),
    db.delete(papers),
    db.delete(researches),
    db.delete(apiTokens),
    db.delete(accessLogs),
    db.delete(appSettings),
    db.delete(users),
  ]);
});

describe("advising router", () => {
  it("encrypts all advising [ENC] columns with exact AADs and leaves zero plaintext in raw SQL", async () => {
    const owner = await createOwner();
    const webCaller = await createWebCaller(owner);

    const research = await webCaller.research.create({
      title: "Clinical NLP Extraction",
      slug: "clinical-nlp-extract",
    });

    const marker = `ADV_SECRET_${randomUUID()}`;
    const created = await webCaller.advising.createNote({
      researchId: research.id,
      sessionDate: "2026-04-02",
      title: `Weekly check-in ${marker}`,
      advisor: `Dr. Elena Vance ${marker}`,
      summary: `Discussed evaluation splits ${marker}`,
      decisions: [`Freeze test split ${marker}`],
      actionItems: [
        {
          title: `Run ablation experiment ${marker}`,
          status: "open",
          dueDate: "2026-04-10",
        },
      ],
    });

    expect(created.createdVia).toBe("web");
    expect(created.actorLabel).toBeNull();
    expect(created.actionItems).toHaveLength(1);
    expect(created.actionItems[0]?.createdVia).toBe("web");

    // Raw-SQL proof on advising_notes
    const { rows: noteRows } = await database.client.execute({
      sql: `SELECT title, advisor, summary, decisions FROM advising_notes WHERE id = ?`,
      args: [created.id],
    });
    expect(noteRows).toHaveLength(1);
    const rawNote = noteRows[0] as unknown as Record<string, string>;

    const noteColumnToAad = {
      title: "advisingNotes.title",
      advisor: "advisingNotes.advisor",
      summary: "advisingNotes.summary",
      decisions: "advisingNotes.decisions",
    } as const;

    for (const [col, aad] of Object.entries(noteColumnToAad)) {
      expect(rawNote[col]).toMatch(/^v1:/);
      expect(rawNote[col]).not.toContain(marker);
      expect(cryptoMod.decryptString(rawNote[col], aad)).toContain(marker);
      expect(() => cryptoMod.decryptString(rawNote[col], "wrong.aad")).toThrow();
    }

    // Raw-SQL proof on advising_action_items
    const { rows: actionRows } = await database.client.execute({
      sql: `SELECT title FROM advising_action_items WHERE id = ?`,
      args: [created.actionItems[0]!.id],
    });
    expect(actionRows).toHaveLength(1);
    const rawActionTitle = (actionRows[0] as unknown as { title: string }).title;
    expect(rawActionTitle).toMatch(/^v1:/);
    expect(rawActionTitle).not.toContain(marker);
    expect(cryptoMod.decryptString(rawActionTitle, "advisingActionItems.title")).toContain(marker);
    expect(() => cryptoMod.decryptString(rawActionTitle, "advisingNotes.title")).toThrow();
  });

  it("supports atomic createNote with actionItems, idempotent clientRequestId retry, server-derived API provenance, and agent_mutation audit", async () => {
    const owner = await createOwner();
    const webCaller = await createWebCaller(owner);

    const research = await webCaller.research.create({
      title: "Study Alpha",
      slug: "study-alpha",
    });
    const otherResearch = await webCaller.research.create({
      title: "Study Beta",
      slug: "study-beta",
    });
    const [paper] = await database.db
      .insert(papers)
      .values({ researchId: research.id, title: "Draft Manuscript" })
      .returning();

    const { token } = await webCaller.security.createToken({ label: "work-laptop" });
    const bearerCaller = await createBearerCaller(token);

    const requestId = `recap-${randomUUID()}`;
    const first = await bearerCaller.advising.createNote({
      researchId: research.id,
      paperId: paper.id,
      sessionDate: "2026-04-05",
      title: "Post-meeting recap",
      advisor: "Dr. Elena Vance",
      summary: "Agreed on baseline comparisons.",
      decisions: ["Add ablation table", "Keep 5-fold CV"],
      actionItems: [
        { title: "Draft Table 3", status: "open", dueDate: "2026-04-12" },
        { title: "Verify citations", status: "in_progress", dueDate: "" },
      ],
      clientRequestId: requestId,
    });

    expect(first.deduplicated).toBe(false);
    expect(first.createdVia).toBe("api_token");
    expect(first.actorLabel).toBe("work-laptop");
    expect(first.paperTitle).toBe("Draft Manuscript");
    expect(first.actionItems).toHaveLength(2);
    expect(first.actionItems.every((item) => item.createdVia === "api_token")).toBe(true);
    expect(first.actionItems.every((item) => item.actorLabel === "work-laptop")).toBe(true);
    expect(first.actionItems[1]?.dueDate).toBeNull();

    // Retrying with the same clientRequestId returns existing note + actions with zero duplicates
    const retry = await bearerCaller.advising.createNote({
      researchId: research.id,
      paperId: paper.id,
      sessionDate: "2026-04-05",
      title: "Post-meeting recap",
      advisor: "Dr. Elena Vance",
      summary: "Agreed on baseline comparisons.",
      decisions: ["Add ablation table", "Keep 5-fold CV"],
      actionItems: [{ title: "Draft Table 3", status: "open", dueDate: "2026-04-12" }],
      clientRequestId: requestId,
    });

    expect(retry.deduplicated).toBe(true);
    expect(retry.id).toBe(first.id);
    expect(retry.actionItems.map((item) => item.id)).toEqual(
      first.actionItems.map((item) => item.id),
    );
    expect(await database.db.$count(advisingNotes)).toBe(1);
    expect(await database.db.$count(advisingActionItems)).toBe(2);

    // Reusing same clientRequestId against a different research is rejected
    await expectTrpcCode(
      bearerCaller.advising.createNote({
        researchId: otherResearch.id,
        sessionDate: "2026-04-05",
        title: "Cross-project replay",
        clientRequestId: requestId,
      }),
      "CONFLICT",
    );

    // Audit log recorded agent_mutation once for the created note
    const logs = await database.db
      .select()
      .from(accessLogs)
      .where(eq(accessLogs.action, "agent_mutation"));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actorType: "api_token",
      target: `advisingNote:${first.id}`,
    });
  });

  it("rejects cross-research paperId and advisingNoteId links with BAD_REQUEST", async () => {
    const owner = await createOwner();
    const webCaller = await createWebCaller(owner);

    const researchA = await webCaller.research.create({ title: "Research A", slug: "research-a" });
    const researchB = await webCaller.research.create({ title: "Research B", slug: "research-b" });

    const [paperB] = await database.db
      .insert(papers)
      .values({ researchId: researchB.id, title: "Paper B" })
      .returning();

    // createNote with cross-research paperId
    await expectTrpcCode(
      webCaller.advising.createNote({
        researchId: researchA.id,
        paperId: paperB.id,
        sessionDate: "2026-04-01",
        title: "Cross-linked note",
      }),
      "BAD_REQUEST",
    );

    const noteA = await webCaller.advising.createNote({
      researchId: researchA.id,
      sessionDate: "2026-04-01",
      title: "Note A",
    });

    // updateNote with cross-research paperId
    await expectTrpcCode(
      webCaller.advising.updateNote({
        id: noteA.id,
        paperId: paperB.id,
      }),
      "BAD_REQUEST",
    );

    // createAction with cross-research advisingNoteId
    await expectTrpcCode(
      webCaller.advising.createAction({
        researchId: researchB.id,
        advisingNoteId: noteA.id,
        title: "Cross-linked action",
      }),
      "BAD_REQUEST",
    );

    const actionB = await webCaller.advising.createAction({
      researchId: researchB.id,
      title: "Standalone action B",
    });

    // updateAction with cross-research advisingNoteId
    await expectTrpcCode(
      webCaller.advising.updateAction({
        id: actionB.id,
        advisingNoteId: noteA.id,
      }),
      "BAD_REQUEST",
    );
  });

  it("updates action status completedAt, filters open actions, enforces webOnlyProcedure deletes, and preserves actions on deleteNote via SET NULL", async () => {
    const owner = await createOwner();
    const webCaller = await createWebCaller(owner);

    const research = await webCaller.research.create({
      title: "Lifecycle Study",
      slug: "lifecycle-study",
    });

    const note = await webCaller.advising.createNote({
      researchId: research.id,
      sessionDate: "2026-04-08",
      title: "Thesis Milestone Review",
      summary: "Review chapter 3 methodology.",
      actionItems: [{ title: "Revise Figure 2", status: "open", dueDate: "2026-04-15" }],
    });
    const linkedActionId = note.actionItems[0]!.id;

    const standalone = await webCaller.advising.createAction({
      researchId: research.id,
      title: "Submit ethics addendum",
      status: "in_progress",
      dueDate: "2026-04-12",
    });

    // Transition status to done -> sets completedAt; transition back -> clears completedAt
    const markedDone = await webCaller.advising.updateActionStatus({
      id: standalone.id,
      status: "done",
    });
    expect(markedDone.status).toBe("done");
    expect(markedDone.completedAt).toBeInstanceOf(Date);

    // openOnly / includeDone=false hides done items while reporting accurate counts and linked note metadata
    const openOnlyList = await webCaller.advising.listActions({
      researchId: research.id,
      openOnly: true,
    });
    expect(openOnlyList.counts).toEqual({ open: 1, inProgress: 0, done: 1, openTotal: 1 });
    expect(openOnlyList.items).toHaveLength(1);
    expect(openOnlyList.items[0]).toMatchObject({
      id: linkedActionId,
      title: "Revise Figure 2",
      note: {
        id: note.id,
        sessionDate: "2026-04-08",
        title: "Thesis Milestone Review",
      },
    });

    const reopened = await webCaller.advising.updateActionStatus({
      id: standalone.id,
      status: "open",
    });
    expect(reopened.completedAt).toBeNull();

    // Bearer token is rejected with FORBIDDEN on deleteNote and deleteAction
    const { token } = await webCaller.security.createToken({ label: "ci-agent" });
    const bearerCaller = await createBearerCaller(token);
    await expectTrpcCode(bearerCaller.advising.deleteNote({ id: note.id }), "FORBIDDEN");
    await expectTrpcCode(
      bearerCaller.advising.deleteAction({ id: standalone.id }),
      "FORBIDDEN",
    );

    // Web deleteNote removes the note while keeping linked action items standalone (advisingNoteId = null)
    const deletedNote = await webCaller.advising.deleteNote({ id: note.id });
    expect(deletedNote).toEqual({ deleted: true, id: note.id });

    const remainingActions = await webCaller.advising.listActions({
      researchId: research.id,
      includeDone: true,
    });
    expect(remainingActions.items).toHaveLength(2);
    const preserved = remainingActions.items.find((item) => item.id === linkedActionId);
    expect(preserved).toBeDefined();
    expect(preserved?.advisingNoteId).toBeNull();
    expect(preserved?.note).toBeNull();

    // Web deleteAction removes action item
    const deletedAction = await webCaller.advising.deleteAction({ id: standalone.id });
    expect(deletedAction).toEqual({ deleted: true, id: standalone.id });
    const finalActions = await webCaller.advising.listActions({ researchId: research.id });
    expect(finalActions.items).toHaveLength(1);
  });

  it("filters listNotes by paperId and updates encrypted note fields", async () => {
    const owner = await createOwner();
    const webCaller = await createWebCaller(owner);

    const research = await webCaller.research.create({
      title: "Filter Study",
      slug: "filter-study",
    });
    const [paperOne, paperTwo] = await database.db
      .insert(papers)
      .values([
        { researchId: research.id, title: "Paper One" },
        { researchId: research.id, title: "Paper Two" },
      ])
      .returning();

    const noteOne = await webCaller.advising.createNote({
      researchId: research.id,
      paperId: paperOne.id,
      sessionDate: "2026-04-01",
      title: "Paper One Meeting",
      advisor: "Dr. Vance",
      summary: "Initial summary",
      decisions: ["Keep dataset A"],
    });
    await webCaller.advising.createNote({
      researchId: research.id,
      paperId: paperTwo.id,
      sessionDate: "2026-04-02",
      title: "Paper Two Meeting",
      summary: "Second summary",
    });

    const filtered = await webCaller.advising.listNotes({
      researchId: research.id,
      paperId: paperOne.id,
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toMatchObject({
      id: noteOne.id,
      paperTitle: "Paper One",
      title: "Paper One Meeting",
    });

    const updated = await webCaller.advising.updateNote({
      id: noteOne.id,
      title: "Paper One Revised",
      advisor: "   ",
      summary: "Updated markdown summary",
      decisions: ["Switch to dataset B"],
    });
    expect(updated).toMatchObject({
      id: noteOne.id,
      title: "Paper One Revised",
      advisor: null,
      summary: "Updated markdown summary",
      decisions: ["Switch to dataset B"],
    });
  });
});
