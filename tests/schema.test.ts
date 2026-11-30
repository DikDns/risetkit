import { eq } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { accessLogs, advisingActionItems, advisingNotes, paperReferences, papers, references, researches, users } from "@/server/db/schema";
import { createTestDatabase } from "./database";

const openTestDatabase = createTestDatabase();
let database: Awaited<ReturnType<typeof openTestDatabase>>;

beforeAll(async () => {
  database = await openTestDatabase();
});

it("runs the generated migration on an empty DB and enables foreign keys on the app connection", async () => {
  const { client } = database;
  expect((await client.execute("PRAGMA foreign_keys")).rows[0]?.foreign_keys).toBe(1);
  expect((await client.execute("SELECT COUNT(*) AS total FROM __drizzle_migrations")).rows[0]?.total)
    .toBeGreaterThan(0);
  expect((await client.execute("PRAGMA foreign_key_check")).rows).toEqual([]);
  await expect(database.db.insert(papers).values({ title: "Orphan paper", researchId: "missing" }))
    .rejects.toMatchObject({ cause: { message: expect.stringContaining("FOREIGN KEY constraint failed") } });
});

it("permits only one active primary focus and permits multiple non-focus rows", async () => {
  const { client, db } = database;
  const { rows } = await client.execute("PRAGMA index_list('researches')");
  expect(rows).toContainEqual(expect.objectContaining({
    name: "researches_primary_focus_unique",
    unique: 1,
    partial: 1,
  }));

  const focus = { abstract: "test fixture", title: "Focus study", isPrimaryFocus: true };
  await db.insert(researches).values([
    { ...focus, slug: "focus" },
    { ...focus, slug: "secondary", isPrimaryFocus: false },
    { ...focus, slug: "archived", isPrimaryFocus: false, status: "archived" },
  ]);
  await expect(db.insert(researches).values({ ...focus, slug: "duplicate" }))
    .rejects.toMatchObject({ cause: { message: expect.stringContaining("UNIQUE constraint failed") } });
  await expect(db.update(researches).set({ status: "completed" }).where(eq(researches.slug, "focus")))
    .rejects.toMatchObject({ cause: { message: expect.stringContaining("researches_primary_focus_active") } });
  await db.update(researches).set({ isPrimaryFocus: false }).where(eq(researches.slug, "focus"));
  await expect(db.update(researches).set({ isPrimaryFocus: true }).where(eq(researches.slug, "archived")))
    .rejects.toMatchObject({ cause: { message: expect.stringContaining("researches_primary_focus_active") } });
  await db.update(researches).set({ isPrimaryFocus: true }).where(eq(researches.slug, "secondary"));
  expect(await db.select({ slug: researches.slug }).from(researches).where(eq(researches.isPrimaryFocus, true)))
    .toEqual([{ slug: "secondary" }]);
});

it("restricts linked reference deletion and preserves rows on each SET NULL relationship", async () => {
  const { client, db } = database;
  const { rows } = await client.execute("PRAGMA foreign_key_list('paper_references')");
  expect(rows).toContainEqual(expect.objectContaining({ from: "reference_id", on_delete: "RESTRICT" }));

  const researchId = "delete-research";
  const paperId = "delete-paper";
  const referenceId = "delete-reference";
  const advisingNoteId = "delete-note";
  const userId = "delete-user";
  await db.insert(researches).values({ id: researchId, slug: researchId, title: "Study", abstract: "test fixture" });
  await db.insert(papers).values({ id: paperId, researchId, title: "Paper" });
  await db.insert(references).values({ id: referenceId, title: "Reference" });
  await db.insert(paperReferences).values({ paperId, referenceId, relevanceNotes: "test fixture" });
  await db.insert(advisingNotes).values({
    id: advisingNoteId, researchId, paperId, sessionDate: "2020-01-01", title: "Note", summary: "test fixture",
  });
  await db.insert(advisingActionItems).values({ advisingNoteId, researchId, title: "Action" });
  await db.insert(users).values({ id: userId, name: "Test User", email: "delete@example.test", passwordHash: "fixture" });
  await db.insert(accessLogs).values({ id: "delete-log", userId, actorType: "web_session", action: "login_success" });

  await expect(db.delete(references).where(eq(references.id, referenceId)))
    .rejects.toMatchObject({ cause: { message: expect.stringContaining("FOREIGN KEY constraint failed") } });
  expect(await db.select().from(paperReferences).where(eq(paperReferences.referenceId, referenceId))).toHaveLength(1);

  await db.delete(papers).where(eq(papers.id, paperId));
  expect(await db.select().from(advisingNotes).where(eq(advisingNotes.id, advisingNoteId)))
    .toEqual([expect.objectContaining({ paperId: null, researchId })]);
  await db.delete(references).where(eq(references.id, referenceId));
  expect(await db.select().from(references).where(eq(references.id, referenceId))).toEqual([]);

  await db.delete(advisingNotes).where(eq(advisingNotes.id, advisingNoteId));
  expect(await db.select().from(advisingActionItems).where(eq(advisingActionItems.researchId, researchId)))
    .toEqual([expect.objectContaining({ advisingNoteId: null, title: "Action" })]);
  await db.delete(users).where(eq(users.id, userId));
  expect(await db.select().from(accessLogs).where(eq(accessLogs.id, "delete-log")))
    .toEqual([expect.objectContaining({ userId: null, action: "login_success" })]);
});
