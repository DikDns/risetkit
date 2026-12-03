import { expect, test } from "@playwright/test";
import { signIn } from "./helpers/auth";

test("E2E-3: papers, references, SOTA inline + drawer lock, stale conflict, reorder, proposed row, and column customize", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/research/rainfall-forecast-v2");

  await page.getByRole("tab", { name: /Papers/ }).click();
  await page.getByRole("button", { name: "New Paper" }).first().click();
  const paperModal = page.getByRole("dialog", { name: "New Paper" });
  await paperModal.getByLabel("Title").fill("Spatio-Temporal Rainfall Survey");
  await paperModal.getByLabel("Type").selectOption("journal_article");
  await paperModal.getByRole("button", { name: "Create Paper" }).click();
  await expect(paperModal).toBeHidden();

  await page.getByRole("link", { name: "Spatio-Temporal Rainfall Survey" }).click();
  await expect(page).toHaveURL(/\/research\/rainfall-forecast-v2\/papers\/[^/]+$/);
  const paperId = page.url().split("/papers/")[1]!;

  // Verify no Export SOTA button
  await expect(page.getByText("Export SOTA")).toHaveCount(0);

  // Add 2 manual references included in SOTA
  for (const ref of [
    {
      title: "Alpha Storm Model",
      authors: "Smith, Alice",
      year: "2024",
      venue: "ICML 2024",
    },
    {
      title: "Beta Radar Net",
      authors: "Chen, Mei",
      year: "2025",
      venue: "NeurIPS 2025",
    },
  ]) {
    await page.getByRole("button", { name: "Add Manual" }).first().click();
    const manualDialog = page.getByRole("dialog", { name: "Add Manual Reference" });
    await manualDialog.getByLabel("Title").fill(ref.title);
    await manualDialog.getByLabel(/Authors/).fill(ref.authors);
    await manualDialog.getByLabel("Year").fill(ref.year);
    await manualDialog.getByLabel("Venue").fill(ref.venue);
    await manualDialog.getByRole("button", { name: "Add Reference" }).click();
    await expect(manualDialog).toBeHidden();
  }

  // Toggle read status & verification inline
  await page.getByRole("button", { name: /Read status for Smith \(2024\)/ }).click();
  await expect(
    page.getByRole("button", { name: /Read status for Smith \(2024\): Reading/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Verification for Smith \(2024\)/ }).click();
  await expect(
    page.getByRole("button", { name: /Verification for Smith \(2024\): Verified/ }),
  ).toBeVisible();

  // Switch to SOTA Table tab
  await page.getByRole("tab", { name: /SOTA Table/ }).click();
  await expect(page.getByText("2 studies in SOTA")).toBeVisible();

  // Inline edit Smith (2024) Method
  await page.getByRole("button", { name: "Smith (2024) Method" }).click();
  const methodBox = page.getByLabel("Smith (2024) Method");
  await methodBox.fill("CNN-LSTM hybrid");
  await methodBox.press("Control+Enter");
  await expect(page.getByRole("button", { name: "Smith (2024) Method" })).toContainText(
    "CNN-LSTM hybrid",
  );

  // Open detail drawer -> locks Smith (2024) table cells & edits all visible columns in drawer
  await page.getByRole("button", { name: "Open detail drawer for Smith (2024)" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  await expect(page.locator('tr[data-drawer-locked="true"]')).toHaveCount(1);
  await expect(page.locator('button[aria-label="Smith (2024) Method"]')).toBeDisabled();

  for (const key of ["method", "dataset", "results", "gap", "derivation"]) {
    await expect(drawer.locator(`#drawer-sota-${key}`)).toBeEditable();
  }
  await drawer.locator("#drawer-sota-dataset").fill("NEXRAD Hourly Gauge");
  await drawer.locator("#drawer-sota-dataset").blur();
  await expect(drawer.getByText("Saved").first()).toBeVisible();

  await drawer.getByRole("button", { name: "Done" }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("button", { name: "Smith (2024) Dataset / Object" })).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Smith (2024) Dataset / Object" }),
  ).toContainText("NEXRAD Hourly Gauge");

  // Stale-save conflict guard: start inline edit, mutate via API, then save
  const refsListRes = await page.request.get(
    `/api/trpc/reference.listForPaper?input=${encodeURIComponent(JSON.stringify({ json: { paperId } }))}`,
  );
  expect(refsListRes.ok()).toBe(true);
  const refsJson = (await refsListRes.json()) as {
    result: { data: { json: Array<{ id: string; reference: { title: string } }> } };
  };
  const smithRef = refsJson.result.data.json.find(
    (item) => item.reference.title === "Alpha Storm Model",
  );
  expect(smithRef).toBeTruthy();

  await page.getByRole("button", { name: "Smith (2024) Method" }).click();
  const conflictBox = page.getByLabel("Smith (2024) Method");
  await conflictBox.fill("Local competing draft");

  const competeRes = await page.request.post("/api/trpc/reference.patchSotaField", {
    data: {
      json: {
        paperReferenceId: smithRef!.id,
        key: "method",
        value: "Remote newer baseline",
        expectedUpdatedAt: 0,
        force: true,
      },
    },
  });
  expect(competeRes.ok()).toBe(true);

  await conflictBox.press("Control+Enter");
  await expect(page.getByText("Remote newer baseline")).toBeVisible();
  await page.getByRole("button", { name: "Overwrite" }).click();
  await expect(page.getByRole("button", { name: "Smith (2024) Method" })).toContainText(
    "Local competing draft",
  );

  // ↑ / ↓ row reorder (move Smith down)
  await page.getByRole("button", { name: "Move Smith (2024) down" }).click();
  await expect(
    page.locator("tbody tr").first().getByText("Chen (2025)"),
  ).toBeVisible();

  // Proposed Research row inline edit
  await page.getByRole("button", { name: "Proposed Research Method" }).click();
  const proposedInput = page.getByLabel("Proposed Research Method");
  await proposedInput.fill("Graph RainFormer");
  await proposedInput.press("Control+Enter");
  await expect(page.getByRole("button", { name: "Proposed Research Method" })).toContainText(
    "Graph RainFormer",
  );

  // Customize Columns: add custom column, hide Positioning / Derivation, then restore it
  await page.getByRole("button", { name: "Customize Columns" }).click();
  const colDialog = page.getByRole("dialog", { name: "Customize SOTA Columns" });
  await colDialog.getByLabel("Label", { exact: true }).fill("Runtime");
  await expect(colDialog.getByLabel("Key", { exact: true })).toHaveValue("runtime");
  await colDialog.getByRole("button", { name: "Add Column" }).click();
  await colDialog.locator('button[title="Hide Positioning / Derivation"]').click();
  await expect(colDialog.getByText(/Restore Hidden Columns \(1\)/)).toBeVisible();
  await colDialog.getByRole("button", { name: "Save Columns" }).click();
  await expect(colDialog).toBeHidden();

  await expect(page.locator("thead").getByText("Runtime")).toBeVisible();
  await expect(page.locator("thead").getByText("Positioning / Derivation")).toHaveCount(0);

  // Restore hidden column & reload to prove persistence
  await page.getByRole("button", { name: "Customize Columns" }).click();
  const colDialog2 = page.getByRole("dialog", { name: "Customize SOTA Columns" });
  await colDialog2.getByRole("button", { name: "Restore" }).click();
  await colDialog2.getByRole("button", { name: "Save Columns" }).click();
  await expect(colDialog2).toBeHidden();

  await page.reload();
  await page.getByRole("tab", { name: /SOTA Table/ }).click();
  await expect(page.locator("thead").getByText("Positioning / Derivation")).toBeVisible();
  await expect(page.locator("thead").getByText("Runtime")).toBeVisible();
  await expect(page.locator("tbody tr").first().getByText("Chen (2025)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Smith (2024) Method" })).toContainText(
    "Local competing draft",
  );
  await expect(page.getByRole("button", { name: "Proposed Research Method" })).toContainText(
    "Graph RainFormer",
  );
});
