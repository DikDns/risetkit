import { expect, test } from "@playwright/test";
import { runCli, signIn } from "./helpers/auth";
import { E2E_OWNER } from "./helpers/constants";

test("E2E-6a: manual Lock bounded 3s SOTA flush failure, no draft leak on /login, ?next= return, and idle lock clock", async ({
  browser,
  page,
}) => {
  await signIn(page);

  // Ensure idle timeout is 15 min
  await page.goto("/settings");
  const idleGroup = page.getByRole("group", { name: "Idle auto-lock timeout" });
  const btn15 = idleGroup.getByRole("button", { name: "15 min" });
  if ((await btn15.getAttribute("aria-pressed")) !== "true") {
    await btn15.click();
    await expect(btn15).toHaveAttribute("aria-pressed", "true");
  }

  // Open paper SOTA table
  await page.goto("/research/rainfall-forecast-v2");
  await page.getByRole("tab", { name: /Papers/ }).click();
  await page.getByRole("link", { name: "Spatio-Temporal Rainfall Survey" }).click();
  await page.getByRole("tab", { name: /SOTA Table/ }).click();

  // Fail SOTA save so manual Lock catches unsaved edit
  await page.route("**/api/trpc/*patchSotaField*", (route) => route.abort("failed"));
  const secretDraft = "SECRET_SOTA_DRAFT_NEVER_LEAK_42";
  await page.getByRole("button", { name: /Chen \(2025\) Method/ }).click();
  await page.getByLabel(/Chen \(2025\) Method/).fill(secretDraft);

  await page.getByRole("button", { name: "Lock" }).click();
  const unsavedDialog = page.getByRole("dialog", { name: "Unsaved SOTA edits" });
  await expect(unsavedDialog).toBeVisible();
  await expect(unsavedDialog.getByText(/Chen \(2025\) · Method/)).toBeVisible();

  await page.unroute("**/api/trpc/*patchSotaField*");
  await unsavedDialog.getByRole("button", { name: "Lock Anyway" }).click();

  await expect(page).toHaveURL(/\/login\?locked=1&next=/);
  const loginBodyText = await page.locator("body").innerText();
  expect(loginBodyText).not.toContain(secretDraft);
  expect(page.url()).not.toContain(secretDraft);

  // Reauthenticate -> returns to ?next= paper route & shows unsaved warning banner
  await page.getByLabel("Email").fill(E2E_OWNER.email);
  await page.locator("#password").fill(E2E_OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/research\/rainfall-forecast-v2\/papers\/[^/]+$/);
  await expect(
    page.getByText("One or more recent SOTA edits could not be confirmed saved before the session locked."),
  ).toBeVisible();

  // Test idle warning + forced idle lock with Playwright clock on an isolated context
  const clockContext = await browser.newContext();
  const clockPage = await clockContext.newPage();
  try {
    await signIn(clockPage);
    await clockPage.clock.install({ time: Date.now() });
    await clockPage.goto("/dashboard");

    await clockPage.clock.runFor(14 * 60_000 + 15_000);
    await expect(
      clockPage.getByText("Your workspace will lock in less than a minute."),
    ).toBeVisible();

    await clockPage.getByRole("button", { name: "Stay signed in" }).click();
    await expect(
      clockPage.getByText("Your workspace will lock in less than a minute."),
    ).toBeHidden();

    await clockPage.clock.runFor(15 * 60_000 + 10_000);
    await expect(clockPage).toHaveURL(/\/login\?locked=1&next=%2Fdashboard/);
  } finally {
    await clockContext.close();
  }
});

test("E2E-6b: one-time rsk_ modal purge, Bearer FORBIDDEN, CLI flips Step 3 to Done, Dark/Light & 390px floor", async ({
  page,
}) => {
  await signIn(page);

  // Revoke any existing active tokens so Step 3 starts Pending -> In progress -> Done
  await page.goto("/settings");
  const revokeButtons = page.getByRole("button", { name: "Revoke", exact: true });
  while ((await revokeButtons.count()) > 0) {
    const beforeCount = await revokeButtons.count();
    await revokeButtons.first().click();
    const revokeModal = page.getByRole("dialog", { name: "Revoke API token" });
    await revokeModal.getByRole("button", { name: "Revoke Token" }).click();
    await expect(revokeModal).toBeHidden();
    await expect(revokeButtons).toHaveCount(beforeCount - 1);
  }

  // Test Light mode + identical one-time token reveal modal structure
  await page.getByRole("group", { name: "Color theme" }).first().getByRole("button", { name: "light" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);

  await page.getByRole("button", { name: "Create Token" }).click();
  const createDialog = page.getByRole("dialog", { name: "Create API Token" });
  await createDialog.getByLabel("Token Label").fill("E2E Step 3 Token");
  await createDialog.getByRole("button", { name: "Create Token" }).click();

  const revealDialog = page.getByRole("dialog", { name: "API Token Created" });
  await expect(revealDialog).toBeVisible();
  const step3Token = (await revealDialog.locator("pre code").innerText()).trim();
  expect(step3Token).toMatch(/^rsk_[0-9a-f]{40}$/);
  await revealDialog.getByRole("button", { name: "Done" }).click();
  await expect(revealDialog).toBeHidden();

  // Raw token purged from client DOM; only masked prefix remains
  const settingsText = await page.locator("body").innerText();
  expect(settingsText).not.toContain(step3Token);
  expect(settingsText).toContain(`${step3Token.slice(0, 10)}…`);

  // Dashboard Step 3 is In progress
  await page.goto("/dashboard");
  await expect(page.getByText(/Token created · Run risetkit context locally to verify/)).toBeVisible();

  // Direct Bearer token on web-only mutation returns 403 FORBIDDEN
  const forbiddenRes = await page.request.post("/api/trpc/security.createToken", {
    headers: { Authorization: `Bearer ${step3Token}` },
    data: { json: { label: "Escalation Attempt" } },
  });
  expect(forbiddenRes.status()).toBe(403);

  // Run local CLI command -> Step 3 flips to Done
  const contextOut = runCli(["context"], step3Token);
  expect(contextOut).toContain("Rainfall Forecast ML v2");

  await page.reload();
  await expect(page.getByText("3/3 done")).toBeVisible();
  await expect(
    page.getByText("Local CLI/MCP agent verified and connected to your workspace."),
  ).toBeVisible();

  // Toggle back to Dark mode
  await page.getByRole("group", { name: "Color theme" }).first().getByRole("button", { name: "dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);

  // 390px responsive floor & forbidden copy check across all 5 private routes
  const paperListRes = await page.request.get(
    `/api/trpc/research.getBySlug?input=${encodeURIComponent(JSON.stringify({ json: { slug: "rainfall-forecast-v2" } }))}`,
  );
  const researchJson = (await paperListRes.json()) as { result: { data: { json: { id: string } } } };
  const papersRes = await page.request.get(
    `/api/trpc/paper.list?input=${encodeURIComponent(JSON.stringify({ json: { researchId: researchJson.result.data.json.id } }))}`,
  );
  const papersJson = (await papersRes.json()) as {
    result: { data: { json: Array<{ id: string }> } };
  };
  const paperId = papersJson.result.data.json[0]!.id;

  await page.setViewportSize({ width: 390, height: 844 });
  const privateRoutes = [
    "/dashboard",
    "/research/rainfall-forecast-v2",
    `/research/rainfall-forecast-v2/papers/${paperId}`,
    "/library",
    "/settings",
  ];

  for (const route of privateRoutes) {
    await page.goto(route);
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      text: document.body.innerText,
    }));
    expect(metrics.scrollWidth, `Horizontal overflow on ${route}`).toBeLessThanOrEqual(
      metrics.innerWidth,
    );
    expect(metrics.text).not.toMatch(/AES-256-GCM|scrypt|Export SOTA|Newsreader/);
  }

  // Mobile sheet navigation works at 390px
  await page.getByRole("button", { name: "Open navigation" }).click();
  const navSheet = page.getByRole("dialog", { name: "Navigation" });
  await expect(navSheet).toBeVisible();
  await navSheet.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
