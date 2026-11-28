import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * #223 / ADR 0007: create an on↔on Transfer from Checking to a fresh
 * Savings account, see the twin row, then delete one side and confirm
 * both disappear. Cleans up the savings account afterwards.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const SAVINGS_NAME = "E2E Transfer Savings";

test.describe("account-to-account transfers (#223)", () => {
  test.afterAll(async () => {
    await prisma.account.deleteMany({ where: { name: SAVINGS_NAME } });
    await prisma.$disconnect();
  });

  test("creating and deleting a transfer updates both account registers", async ({
    page,
  }) => {
    await page.goto("/budget");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "Add account" }).click();
    const form = page
      .locator("form")
      .filter({ has: page.locator("#new-account-name") });
    await form.getByLabel("Name", { exact: true }).fill(SAVINGS_NAME);
    await form.locator("#new-account-type").selectOption("SAVINGS");
    await form.getByRole("button", { name: "Add account" }).click();
    await expect(page).toHaveURL(/\/accounts\/[^/]+$/);

    await page.goto("/budget");
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Checking" }).click();

    await page.getByRole("button", { name: "Add Transaction" }).click();
    const newRow = page
      .getByRole("button", { name: "Save and add another" })
      .locator("xpath=ancestor::div[contains(@class,'bg-brand-700/5')][1]");

    await newRow
      .getByPlaceholder("Payee")
      .fill(`Transfer: ${SAVINGS_NAME}`);
    await newRow
      .locator('input[placeholder="0.00"][class*="text-danger"]')
      .fill("15.00");
    await newRow.getByPlaceholder("Memo").fill("E2E transfer");
    await newRow.getByRole("button", { name: "Save", exact: true }).click();

    await expect(
      page.locator(`input[value="Transfer: ${SAVINGS_NAME}"]`),
    ).toBeVisible();

    await page.getByRole("link", { name: SAVINGS_NAME }).click();
    await expect(
      page.locator('input[value="Transfer: Checking"]'),
    ).toBeVisible();

    page.once("dialog", (dialog) => dialog.accept());
    await page
      .locator('input[value="Transfer: Checking"]')
      .locator(
        "xpath=ancestor::div[contains(@class,'border-b')][1]//button[@title='More actions']",
      )
      .click();
    await page.getByRole("button", { name: "Delete" }).click();

    await expect(
      page.locator('input[value="Transfer: Checking"]'),
    ).toHaveCount(0);

    await page.getByRole("link", { name: "Checking" }).click();
    await expect(
      page.locator(`input[value="Transfer: ${SAVINGS_NAME}"]`),
    ).toHaveCount(0);
  });
});
