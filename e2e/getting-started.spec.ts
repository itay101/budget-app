import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * A fresh User's way to a working budget (#332, onboarding map #313):
 * they answer the language and currency question, add their first
 * account from the Getting started checklist, assign until Ready to
 * Assign is zero, and the checklist goes away for good. Its progress is
 * saved in the database, so another browser picks up at the same step.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

const FRESH_ID = "00000000-0000-0000-0000-000000000032";
const FRESH_EMAIL = "fresh-start-checklist@example.com";

function rowContaining(page: Page, name: string) {
  return page
    .getByText(name, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'grid-cols-2')][1]");
}

test.describe("getting started checklist", () => {
  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test("a fresh user adds an account, assigns to zero, and the checklist goes away", async ({ page, browser }) => {
    await prisma.user.upsert({
      where: { id: FRESH_ID },
      create: { id: FRESH_ID, email: FRESH_EMAIL, locale: "en" },
      update: {},
    });

    await page.goto(`/api/e2e-test-login?userId=${FRESH_ID}`);
    await page.goto("/budget");
    await expect(page).toHaveURL(/\/start$/);
    await page.getByRole("combobox").first().selectOption("en");
    await page.getByRole("combobox").nth(1).selectOption("USD");
    await page.getByRole("button").click();
    await expect(page).toHaveURL(/\/budget$/);

    const checklist = page.getByRole("region", { name: "Getting started" });
    await expect(checklist).toBeVisible();
    await expect(checklist.getByText("1 of 3 steps to a working budget")).toBeVisible();

    await checklist.getByRole("button", { name: "Add account" }).click();
    await checklist.getByLabel("Account name").fill("Checking");
    await checklist.getByLabel("Today's balance").fill("100");
    await checklist.getByRole("button", { name: "Add account" }).click();
    await expect(checklist.getByText("2 of 3 steps to a working budget")).toBeVisible();
    await expect(checklist.getByText(/Give every dollar a job/)).toBeVisible();

    // Progress is saved in the database, not the browser: a new browser
    // (another device, or after signing out) picks up at the same step.
    const budgetId = (await prisma.budget.findFirstOrThrow({ where: { ownerId: FRESH_ID, deleted: false } })).id;
    await expect
      .poll(async () => (await prisma.budget.findUniqueOrThrow({ where: { id: budgetId } })).gettingStartedAccountAt)
      .not.toBeNull();
    const otherDevice = await browser.newContext();
    const otherPage = await otherDevice.newPage();
    await otherPage.goto(`/api/e2e-test-login?userId=${FRESH_ID}`);
    await otherPage.goto("/budget");
    await expect(
      otherPage.getByRole("region", { name: "Getting started" }).getByText("2 of 3 steps to a working budget"),
    ).toBeVisible();
    await otherDevice.close();

    const row = rowContaining(page, "🍔 Food");
    await row.locator('input[type="number"]').fill("100");
    await row.getByTitle("Save").click();
    await expect(row.getByText("$100.00").first()).toBeVisible();

    await page.reload();
    await expect(page.getByRole("region", { name: "Getting started" })).toHaveCount(0);

    const budget = await prisma.budget.findUniqueOrThrow({ where: { id: budgetId } });
    expect(budget.gettingStartedAssignedAt).not.toBeNull();
    expect(budget.gettingStartedHiddenAt).not.toBeNull();
  });
});
