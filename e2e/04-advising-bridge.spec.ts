import { expect, test } from "@playwright/test";
import { runCli, signIn } from "./helpers/auth";

test("E2E-4: advising note + standalone action Undo toast, idempotent CLI recap, and delete note SET NULL", async ({
  page,
}) => {
  await signIn(page);

  // Create API token on /settings
  await page.goto("/settings");
  await page.getByRole("button", { name: "Create Token" }).click();
  const createTokenDialog = page.getByRole("dialog", { name: "Create API Token" });
  await createTokenDialog.getByLabel("Token Label").fill("E2E CLI Bridge");
  await createTokenDialog.getByRole("button", { name: "Create Token" }).click();

  const revealDialog = page.getByRole("dialog", { name: "API Token Created" });
  await expect(revealDialog).toBeVisible();
  const rawToken = (await revealDialog.locator("pre code").innerText()).trim();
  expect(rawToken).toMatch(/^rsk_[0-9a-f]{40}$/);
  await revealDialog.getByRole("button", { name: "Done" }).click();
  await expect(revealDialog).toBeHidden();

  // Navigate to Research -> Advising tab
  await page.goto("/research/rainfall-forecast-v2");
  await page.getByRole("tab", { name: /Advising/ }).click();

  // Create manual advising note with decision + inline action
  await page.getByRole("button", { name: "New Advising Note" }).first().click();
  const noteDialog = page.getByRole("dialog", { name: "New advising note" });
  await noteDialog.getByLabel("Title").fill("Baseline review");
  await noteDialog.getByLabel("Advisor").fill("Dr. Rivera");
  await noteDialog.getByLabel("Decisions").fill("Freeze validation split");
  await noteDialog.getByLabel("Decisions").press("Enter");
  await noteDialog.getByRole("button", { name: "Add action" }).click();
  await noteDialog.getByLabel("Action item title").fill("Verify RMSE scripts");
  await noteDialog.getByRole("button", { name: "Create Note" }).click();
  await expect(noteDialog).toBeHidden();

  await expect(page.getByRole("heading", { name: "Baseline review" })).toBeVisible();
  await expect(page.getByText("Freeze validation split")).toBeVisible();
  await expect(page.getByText("Verify RMSE scripts").first()).toBeVisible();

  // Quick-add standalone action -> Open -> In progress -> Done -> Undo toast
  await page.getByLabel("Add action item").fill("Check station metadata");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const standaloneRow = page.locator("li", { hasText: "Check station metadata" });
  await expect(standaloneRow).toBeVisible();

  await standaloneRow.getByRole("button", { name: "Open" }).click();
  await expect(standaloneRow.getByRole("button", { name: "In progress" })).toBeVisible();
  await standaloneRow.getByRole("button", { name: "In progress" }).click();

  const undoButton = page.getByRole("button", { name: "Undo" });
  await expect(undoButton).toBeVisible();
  await undoButton.click();
  await expect(standaloneRow.getByRole("button", { name: "In progress" })).toBeVisible();

  // Run real CLI advising add twice with identical --client-request-id
  const cliArgs = [
    "advising",
    "add",
    "--research",
    "rainfall-forecast-v2",
    "--date",
    "2026-11-10",
    "--title",
    "CLI Synced Recap",
    "--advisor",
    "Dr. Rivera",
    "--decision",
    "Use 6h lag window",
    "--actions-json",
    JSON.stringify([{ title: "Run lag-6 ablation" }]),
    "--client-request-id",
    "e2e-recap-01",
    "--json",
  ];
  const firstOut = JSON.parse(runCli(cliArgs, rawToken)) as { id: string; deduplicated: boolean };
  const secondOut = JSON.parse(runCli(cliArgs, rawToken)) as { id: string; deduplicated: boolean };
  expect(firstOut.deduplicated).toBe(false);
  expect(secondOut.deduplicated).toBe(true);
  expect(secondOut.id).toBe(firstOut.id);

  await page.reload();
  await page.getByRole("tab", { name: /Advising/ }).click();
  await expect(page.getByRole("heading", { name: "CLI Synced Recap" })).toHaveCount(1);
  await expect(page.getByText("Added via CLI (E2E CLI Bridge)").first()).toBeVisible();
  await expect(page.getByText("Use 6h lag window")).toBeVisible();
  await expect(page.getByText("Run lag-6 ablation").first()).toBeVisible();

  // Delete manual advising note -> linked action preserved as Standalone (SET NULL)
  await page.getByRole("button", { name: 'Delete "Baseline review"' }).click();
  const deleteDialog = page.getByRole("dialog", { name: "Delete advising note" });
  await expect(deleteDialog.getByText(/Standalone tasks/i)).toBeVisible();
  await deleteDialog.getByRole("button", { name: "Delete Note" }).click();
  await expect(deleteDialog).toBeHidden();

  await expect(page.getByRole("heading", { name: "Baseline review" })).toHaveCount(0);
  const preservedActionRow = page
    .locator("section", { hasText: "Action Items" })
    .locator("li", { hasText: "Verify RMSE scripts" });
  await expect(preservedActionRow).toBeVisible();
  await expect(preservedActionRow.getByText("Standalone")).toBeVisible();
});
