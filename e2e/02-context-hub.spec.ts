import { expect, test } from "@playwright/test";
import { signIn } from "./helpers/auth";

test("E2E-2: artifact CRUD, metadata + slug rename, old URL 404, and Copy Agent Context toast", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);

  await page.goto("/research/rainfall-forecast-ml");
  await expect(page.getByRole("heading", { name: "Rainfall Forecast ML" })).toBeVisible();

  // Artifact CRUD
  await page.getByRole("button", { name: "Add Artifact" }).click();
  const addDialog = page.getByRole("dialog", { name: "Add artifact" });
  await addDialog.getByLabel("Label").fill("Architecture Diagram");
  await addDialog.getByLabel("Type").selectOption("drawio");
  await addDialog.getByLabel("URL or Local Path").fill("https://app.diagrams.net/e2e-arch");
  await addDialog.getByLabel("Relevance Note").fill("Primary system architecture for rainfall model.");
  await addDialog.getByRole("button", { name: "Add Artifact" }).click();
  await expect(addDialog).toBeHidden();
  await expect(page.getByText("Architecture Diagram")).toBeVisible();

  await page.getByRole("button", { name: "Add Artifact" }).click();
  const secondDialog = page.getByRole("dialog", { name: "Add artifact" });
  await secondDialog.getByLabel("Label").fill("Temporary Scratch Notes");
  await secondDialog.getByLabel("Type").selectOption("other");
  await secondDialog.getByLabel("URL or Local Path").fill("~/notes/scratch.md");
  await secondDialog.getByRole("button", { name: "Add Artifact" }).click();
  await expect(secondDialog).toBeHidden();
  await expect(page.getByText("Temporary Scratch Notes")).toBeVisible();

  // Filter by draw.io
  await page.getByRole("group", { name: "Filter artifacts by type" }).getByRole("button", { name: "draw.io" }).click();
  await expect(page.getByText("Architecture Diagram")).toBeVisible();
  await expect(page.getByText("Temporary Scratch Notes")).toBeHidden();

  await page.getByRole("group", { name: "Filter artifacts by type" }).getByRole("button", { name: "All" }).click();
  await expect(page.getByText("Temporary Scratch Notes")).toBeVisible();

  // Edit first artifact & delete second artifact
  await page.getByRole("button", { name: "Edit Architecture Diagram" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit artifact" });
  await editDialog.getByLabel("Label").fill("Architecture Diagram v2");
  await editDialog.getByRole("button", { name: "Save Artifact" }).click();
  await expect(editDialog).toBeHidden();
  await expect(page.getByText("Architecture Diagram v2")).toBeVisible();

  await page.getByRole("button", { name: "Delete Temporary Scratch Notes" }).click();
  const confirmDelete = page.getByRole("dialog", { name: "Remove artifact" });
  await confirmDelete.getByRole("button", { name: "Remove" }).click();
  await expect(confirmDelete).toBeHidden();
  await expect(page.getByText("Temporary Scratch Notes")).toBeHidden();

  // Metadata edit, Write -> Preview Markdown, and slug rename
  await page.getByRole("heading", { name: "Research Metadata & Abstract" }).scrollIntoViewIfNeeded();
  const metadataSection = page.locator("section", { hasText: "Research Metadata & Abstract" });
  await metadataSection.getByLabel("Title").fill("Rainfall Forecast ML v2");
  await metadataSection.getByLabel("Slug").fill("rainfall-forecast-v2");
  await metadataSection.getByLabel("Keywords").fill("precipitation");
  await metadataSection.getByLabel("Keywords").press("Enter");

  await metadataSection.getByLabel("Abstract").fill("## Study Goal\n\nEvaluate **spatio-temporal** transformers.");
  await metadataSection.getByRole("tab", { name: "Preview" }).click();
  await expect(metadataSection.locator("h2", { hasText: "Study Goal" })).toBeVisible();
  await metadataSection.getByRole("tab", { name: "Write" }).click();

  await metadataSection.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/research\/rainfall-forecast-v2$/);
  await expect(page.getByRole("heading", { name: "Rainfall Forecast ML v2" })).toBeVisible();

  // Sidebar links reflect renamed slug
  await expect(
    page.locator('aside a[href="/research/rainfall-forecast-v2"]'),
  ).toBeVisible();

  // Copy Agent Context toast + clipboard content
  await page.getByRole("button", { name: "Copy Agent Context" }).first().click();
  await expect(page.getByText(/Copied agent context \(~[\d,]+ tokens\)/)).toBeVisible();
  const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboardText).toContain("Rainfall Forecast ML v2");
  expect(clipboardText).toContain("Architecture Diagram v2");

  // Old slug returns 404
  await page.goto("/research/rainfall-forecast-ml");
  await expect(page.getByRole("heading", { name: "Research project not found" })).toBeVisible();
});
