import { expect, test } from "@playwright/test";
import { runSeedOwner, signIn } from "./helpers/auth";
import { E2E_OWNER } from "./helpers/constants";

test("E2E-1: provisioned owner sign-in, Step 1 onboarding, and second-session block on password change/reseed", async ({
  browser,
  page,
  request,
}) => {
  const unauthenticated = await request.get("/dashboard", { maxRedirects: 0 });
  expect(unauthenticated.status()).toBe(307);
  expect(unauthenticated.headers().location).toMatch(/\/login\?next=%2Fdashboard/);
  const redirectBody = await unauthenticated.text();
  expect(redirectBody).not.toContain("No research projects yet");

  await signIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("No research projects yet")).toBeVisible();
  await expect(page.getByText("0/3 done")).toBeVisible();

  await page.getByRole("button", { name: "New Research" }).first().click();
  const modal = page.getByRole("dialog", { name: "New research project" });
  await expect(modal).toBeVisible();

  await modal.getByLabel("Title").fill("Rainfall Forecast ML");
  await expect(modal.getByLabel("Slug")).toHaveValue("rainfall-forecast-ml");
  await modal.getByLabel("Source Doc URL").fill("https://docs.google.com/document/d/e2e-rain");
  await modal.getByRole("button", { name: "Create Research" }).click();

  await expect(page).toHaveURL(/\/research\/rainfall-forecast-ml$/);
  await expect(page.getByRole("heading", { name: "Rainfall Forecast ML" })).toBeVisible();

  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("1/3 done")).toBeVisible();
  await expect(page.getByText("PRIMARY FOCUS")).toBeVisible();
  await expect(page.getByRole("link", { name: /Open Google Docs/ })).toBeVisible();

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  try {
    await signIn(secondPage);
    await expect(secondPage).toHaveURL(/\/dashboard$/);
    await expect(secondPage.getByText("PRIMARY FOCUS")).toBeVisible();

    const rotatedPassword = "RisetKit-E2E-Rotated-2026!";
    await page.goto("/settings");
    await page.getByRole("button", { name: "Change Password" }).click();
    const pwdDialog = page.getByRole("dialog", { name: "Change Password" });
    await pwdDialog.getByLabel("Current Password").fill(E2E_OWNER.password);
    await pwdDialog.getByRole("textbox", { name: "New Password", exact: true }).fill(rotatedPassword);
    await pwdDialog.getByRole("textbox", { name: "Confirm New Password", exact: true }).fill(rotatedPassword);
    await pwdDialog.getByRole("button", { name: "Update Password" }).click();
    await expect(pwdDialog).toBeHidden();

    // Primary context stays signed in
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText("Rainfall Forecast ML").first()).toBeVisible();

    // Second context raw SSR request is blocked and omits private data
    const secondCookies = await secondContext.cookies();
    const sessionCookieHeader = secondCookies
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    const blockedRes = await request.get("/dashboard", {
      headers: { cookie: sessionCookieHeader },
      maxRedirects: 0,
    });
    expect(blockedRes.status()).toBe(307);
    expect(blockedRes.headers().location).toMatch(/\/login\?locked=1/);
    const blockedHtml = await blockedRes.text();
    expect(blockedHtml).not.toContain("Rainfall Forecast ML");

    // Re-seed back to canonical owner password -> primary context old cookie is invalidated
    runSeedOwner({ password: E2E_OWNER.password });
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?locked=1/);
  } finally {
    await secondContext.close();
  }
});
