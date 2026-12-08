import { expect, test } from "@playwright/test";
import { adminZotero, signIn } from "./helpers/auth";
import { VALID_ZOTERO_KEY } from "./helpers/constants";

test("E2E-5: Zotero sync (429/timeout/304 auto-link), HTTP 412 compare/reconcile, merge swap + identity transfer + stale preview, and guarded delete", async ({
  page,
}) => {
  await adminZotero("/__admin/reset", {});
  await signIn(page);

  // Connect Zotero in /settings#zotero
  await page.goto("/settings#zotero");
  await page.getByLabel(/Paste Zotero Private API Key/).fill(VALID_ZOTERO_KEY);
  await page.getByRole("button", { name: "Connect & Auto-Detect" }).click();
  await expect(page.getByText("e2e_scholar", { exact: true })).toBeVisible();
  await expect(page.getByText("554433")).toBeVisible();

  // Navigate to the survey paper created in E2E-3
  await page.goto("/research/rainfall-forecast-v2");
  await page.getByRole("tab", { name: /Papers/ }).click();
  await page.getByRole("link", { name: "Spatio-Temporal Rainfall Survey" }).click();
  await expect(page).toHaveURL(/\/research\/rainfall-forecast-v2\/papers\/[^/]+$/);

  // Queue 429 + timeout faults on page 2 (start=2) for sync
  await adminZotero("/__admin/faults", {
    faults: [
      { matchStart: 2, status: 429, retryAfter: 1 },
      { matchStart: 2, delayMs: 2500 },
    ],
  });

  await page.getByRole("button", { name: "Sync Zotero" }).first().click();
  const syncDialog = page.getByRole("dialog", { name: "Sync Zotero Collection" });
  await syncDialog.getByLabel("Collection scope").selectOption("COL00001");
  await syncDialog.getByRole("button", { name: "Start Sync" }).click();

  // Verify HTTP 429 backoff -> resume
  await expect(syncDialog.getByText(/Zotero rate limit reached/i)).toBeVisible();
  const resumeRateBtn = syncDialog.getByRole("button", { name: "Resume Sync" });
  await expect(resumeRateBtn).toBeEnabled({ timeout: 5_000 });
  await resumeRateBtn.click();

  // Verify Timeout checkpoint -> Resume from Last Checkpoint
  await expect(syncDialog.getByText(/Sync request timed out/i)).toBeVisible();
  await syncDialog.getByRole("button", { name: "Resume from Last Checkpoint" }).click();

  await expect(syncDialog.getByText("Sync summary")).toBeVisible();
  await expect(syncDialog.getByText("Zotero sync complete").or(syncDialog.locator("div", { hasText: "Added" }).first())).toBeVisible();
  await syncDialog.getByRole("button", { name: "Close" }).first().click();
  await expect(syncDialog).toBeHidden();

  await expect(
    page.getByText("Convective Precipitation Nowcasting via Radar Echo Attention"),
  ).toBeVisible();
  await expect(page.getByText("Graph Neural Fields for Monsoon Basin Calibration")).toBeVisible();
  await expect(page.getByText("Quantile Residual Ensembles for Sub-Hourly Rainfall")).toBeVisible();

  // Unlink ZOT00001 from paper, then sync again (hits HTTP 304) with Auto-link ON -> re-links ZOT00001
  const patelRow = page.locator("tbody tr", {
    hasText: "Convective Precipitation Nowcasting via Radar Echo Attention",
  });
  await patelRow.getByRole("button", { name: "Unlink" }).click();
  const unlinkModal = page.getByRole("dialog", { name: "Unlink reference from paper" });
  await unlinkModal.getByRole("button", { name: "Unlink" }).click();
  await expect(unlinkModal).toBeHidden();
  await expect(patelRow).toHaveCount(0);

  await page.getByRole("button", { name: "Sync Zotero" }).first().click();
  const sync304Dialog = page.getByRole("dialog", { name: "Sync Zotero Collection" });
  await sync304Dialog.getByLabel("Collection scope").selectOption("COL00001");
  await sync304Dialog.getByRole("button", { name: "Start Sync" }).click();
  await expect(sync304Dialog.getByText("Sync summary")).toBeVisible();
  await sync304Dialog.getByRole("button", { name: "Close" }).first().click();
  await expect(
    page.getByText("Convective Precipitation Nowcasting via Radar Echo Attention"),
  ).toBeVisible();

  // Go to /library: assert ZERO Unlink buttons on /library
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Reference Library" })).toBeVisible();
  await expect(page.locator("table").getByRole("button", { name: /^Unlink$/ })).toHaveCount(0);

  // Edit ZOT00001 locally -> Modified locally -> bump remote -> Push to Zotero hits HTTP 412 -> compare & reconcile
  const zot1LibRow = page.locator("tbody tr", {
    hasText: "Convective Precipitation Nowcasting via Radar Echo Attention",
  });
  await zot1LibRow.getByRole("button", { name: /Edit/ }).click();
  const editDrawer = page.getByRole("dialog");
  await editDrawer.locator("#edit-ref-title").fill("Convective Nowcasting Revised Local");
  await editDrawer.getByRole("button", { name: "Save changes" }).click();
  await expect(editDrawer.getByText("Modified locally")).toBeVisible();

  await adminZotero("/__admin/bump-remote", {
    key: "ZOT00001",
    title: "Convective Nowcasting Remote Updated",
    version: 15,
  });

  await editDrawer.getByRole("button", { name: "Push to Zotero" }).click();
  await expect(editDrawer.locator("[data-conflict-412-banner]")).toBeVisible();
  await expect(editDrawer.getByText("Sync Collection First")).toHaveCount(0);

  await editDrawer.getByRole("button", { name: "Compare Remote Version" }).click();
  const compareDialog = page.getByRole("dialog", { name: /Compare/i });
  await expect(compareDialog.getByText("Convective Nowcasting Revised Local")).toBeVisible();
  await expect(compareDialog.getByText("Convective Nowcasting Remote Updated")).toBeVisible();

  await compareDialog.getByRole("button", { name: "Retry Push After Review" }).click();
  await expect(compareDialog).toBeHidden();
  await expect(page.getByText("Pushed reference to Zotero.")).toBeVisible();
  await expect(editDrawer.getByText("ZOT00001")).toBeVisible();
  await expect(editDrawer.getByText("· v16")).toBeVisible();
  await expect(editDrawer.getByText("Modified locally", { exact: true })).toHaveCount(0);
  await editDrawer.getByRole("button", { name: "Close" }).first().click();
  await expect(editDrawer).toBeHidden();

  // Create a local-only reference to test Merge Duplicates (Swap reset, Zotero key transfer, stale preview rejection)
  await page.getByRole("button", { name: "Add Reference" }).click();
  const addRefDialog = page.getByRole("dialog", { name: "Add Reference" });
  await addRefDialog.getByLabel("Title").fill("Duplicate Keep Local Monsoon Study");
  await addRefDialog.getByRole("button", { name: "Add Reference" }).click();
  await expect(addRefDialog).toBeHidden();

  const libRes = await page.request.get(
    `/api/trpc/reference.listLibrary?input=${encodeURIComponent(JSON.stringify({ json: { limit: 50, offset: 0, facet: "all" } }))}`,
  );
  const libJson = (await libRes.json()) as {
    result: { data: { json: { items: Array<{ id: string; title: string; zoteroKey: string | null }> } } };
  };
  const localKeep = libJson.result.data.json.items.find(
    (item) => item.title === "Duplicate Keep Local Monsoon Study",
  )!;
  const zot2Dup = libJson.result.data.json.items.find((item) => item.zoteroKey === "ZOT00002")!;
  expect(localKeep).toBeTruthy();
  expect(zot2Dup).toBeTruthy();

  await page.getByRole("button", { name: "Merge Duplicates" }).click();
  const mergeDialog = page.getByRole("dialog", { name: "Merge Duplicate References" });
  await mergeDialog.locator("#merge-keep-select").selectOption(localKeep.id);
  await mergeDialog.locator("#merge-duplicate-select").selectOption(zot2Dup.id);
  await expect(mergeDialog.locator("[data-zotero-transfer-notice]")).toBeVisible();

  // Swap Keep <-> Duplicate resets selection & updates preview, then swap back
  await mergeDialog.getByRole("button", { name: "Swap Keep and Duplicate" }).click();
  await expect(mergeDialog.locator("#merge-keep-select")).toHaveValue(zot2Dup.id);
  await expect(mergeDialog.locator("[data-zotero-transfer-notice]")).toHaveCount(0);
  await mergeDialog.getByRole("button", { name: "Swap Keep and Duplicate" }).click();
  await expect(mergeDialog.locator("#merge-keep-select")).toHaveValue(localKeep.id);
  await expect(mergeDialog.locator("[data-zotero-transfer-notice]")).toBeVisible();

  // Mutate Keep via API to force stale preview rejection, then confirm updated preview
  await page.request.post("/api/trpc/reference.upsert", {
    data: {
      json: {
        id: localKeep.id,
        tags: ["stale-check"],
      },
    },
  });
  await mergeDialog.getByRole("button", { name: "Merge References" }).click();
  await expect(
    mergeDialog.getByText(/One of the selected references changed after this preview was loaded/),
  ).toBeVisible();
  await mergeDialog.getByRole("button", { name: "Merge References" }).click();
  await expect(mergeDialog).toBeHidden();

  const mergedKeepRow = page.locator("tbody tr", {
    hasText: "Duplicate Keep Local Monsoon Study",
  });
  await expect(mergedKeepRow.getByText("ZOT00002")).toBeVisible();
  await expect(
    page.locator("tbody tr", { hasText: "Graph Neural Fields for Monsoon Basin Calibration" }),
  ).toHaveCount(0);

  // Guarded Delete blocked -> click linked paper -> Unlink -> Delete cleanly
  const zot1UpdatedRow = page.locator("tbody tr", {
    hasText: "Convective Nowcasting Revised Local",
  });
  await zot1UpdatedRow.getByRole("button", { name: /Delete/ }).click();
  const blockedConfirmDialog = page.getByRole("dialog", { name: /Delete reference locally/i });
  await blockedConfirmDialog.getByRole("button", { name: "Delete Reference" }).click();
  const blockedDialog = page.getByRole("dialog", { name: /Cannot delete linked reference/i });
  await expect(blockedDialog).toBeVisible();
  await blockedDialog.getByRole("link", { name: /Spatio-Temporal Rainfall Survey/ }).click();
  await expect(page).toHaveURL(/\/research\/rainfall-forecast-v2\/papers\/[^/]+$/);

  const paperRow = page.locator("tbody tr", { hasText: "Convective Nowcasting Revised Local" });
  await paperRow.getByRole("button", { name: "Unlink" }).click();
  const confirmUnlink = page.getByRole("dialog", { name: "Unlink reference from paper" });
  await confirmUnlink.getByRole("button", { name: "Unlink" }).click();
  await expect(confirmUnlink).toBeHidden();

  await page.goto("/library");
  const unlinkedZot1Row = page.locator("tbody tr", {
    hasText: "Convective Nowcasting Revised Local",
  });
  await unlinkedZot1Row.getByRole("button", { name: /Delete/ }).click();
  const deleteLocalDialog = page.getByRole("dialog", { name: /Delete reference locally/i });
  await deleteLocalDialog.getByRole("button", { name: "Delete Reference" }).click();
  await expect(deleteLocalDialog).toBeHidden();
  await expect(unlinkedZot1Row).toHaveCount(0);
});
