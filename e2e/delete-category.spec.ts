import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Hard-delete a category (ADR 0012, #241): with no transactions, assigned
 * money returns to Ready to Assign; with transactions, a replacement is
 * required. Uses unique category names on the seeded budget; afterEach
 * removes any leftovers so later specs aren't poisoned.
 */

const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const CATEGORY_NAMES = ["E2E Delete RTA Return", "E2E Delete Merge Source"] as const;

function utcMonthKey() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function rowContaining(page: Page, name: string) {
  return page
    .locator("main")
    .getByText(name, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'grid-cols-2')][1]");
}

async function addCategory(page: Page, groupLabel: string, name: string) {
  const groupHeader = page
    .locator("main")
    .getByText(groupLabel, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'bg-neutral-100')][1]");
  await groupHeader.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(rowContaining(page, name)).toBeVisible();
}

/**
 * Delete lives in the inline rename row (ADR 0012). After opening rename,
 * the category name is an input — don't re-query the row by visible text.
 */
async function openDeleteDialog(page: Page, name: string) {
  const row = rowContaining(page, name);
  await row.getByTitle("Rename or hide category").click();
  const renameForm = page.locator("form").filter({
    has: page.getByLabel("Category name"),
  });
  await expect(renameForm.getByLabel("Category name")).toHaveValue(name);
  await renameForm.getByTitle("Delete category").click();
  const dialog = page.getByRole("dialog", { name: new RegExp(`Delete ${name}`) });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function removeLeftoverFixtures() {
  const budget = await prisma.budget.findFirst({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    select: { id: true },
  });
  if (!budget) return;

  // The merge test's cafe purchase (and any still on a leftover category)
  // must go, with Checking's cached balance put back — otherwise smoke /
  // next-month-warning see a permanent -$12.00.
  const cafeTxns = await prisma.transaction.findMany({
    where: {
      OR: [
        { payee: { budgetId: budget.id, name: "E2E Delete Cafe" } },
        {
          category: {
            name: { in: [...CATEGORY_NAMES] },
            categoryGroup: { budgetId: budget.id },
          },
        },
      ],
    },
    select: { id: true, amount: true, accountId: true },
  });
  for (const txn of cafeTxns) {
    await prisma.transaction.delete({ where: { id: txn.id } });
    await prisma.account.update({
      where: { id: txn.accountId },
      data: { balance: { decrement: txn.amount } },
    });
  }
  await prisma.payee.deleteMany({
    where: { budgetId: budget.id, name: "E2E Delete Cafe" },
  });

  const leftovers = await prisma.category.findMany({
    where: {
      name: { in: [...CATEGORY_NAMES] },
      categoryGroup: { budgetId: budget.id },
    },
    select: { id: true },
  });
  if (leftovers.length === 0) return;
  const ids = leftovers.map((c) => c.id);
  await prisma.categoryMonth.deleteMany({ where: { categoryId: { in: ids } } });
  await prisma.categoryTarget.deleteMany({ where: { categoryId: { in: ids } } });
  await prisma.categoryTargetSnooze.deleteMany({ where: { categoryId: { in: ids } } });
  await prisma.category.deleteMany({ where: { id: { in: ids } } });
}

test.describe("delete category", () => {
  test.afterEach(async () => {
    await removeLeftoverFixtures();
  });

  test.afterAll(async () => {
    await removeLeftoverFixtures();
    await prisma.$disconnect();
  });

  test("assignments with no transactions return to Ready to Assign", async ({ page }) => {
    const name = CATEGORY_NAMES[0];
    await page.goto(`/budget?month=${utcMonthKey()}`);
    await addCategory(page, "Immediate Obligations", name);

    const row = rowContaining(page, name);
    await row.locator('input[type="number"]').fill("40");
    await row.getByTitle("Save").click();
    await expect(row.getByTitle("Move money")).toContainText("40.00");

    const dialog = await openDeleteDialog(page, name);
    await expect(dialog).toContainText("Ready to Assign");
    await expect(dialog.getByLabel("Replacement category")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Delete category" }).click();

    await expect(page.locator("main").getByText(name, { exact: true })).toHaveCount(0);
  });

  test("transactions require a replacement category", async ({ page }) => {
    const name = CATEGORY_NAMES[1];
    await page.goto(`/budget?month=${utcMonthKey()}`);
    await addCategory(page, "Immediate Obligations", name);

    await page.getByRole("link", { name: "Checking" }).click();
    await expect(page.getByRole("heading", { name: "Checking" })).toBeVisible();
    await page.getByRole("button", { name: "Add Transaction" }).click();
    const form = page
      .getByRole("button", { name: "Save and add another" })
      .locator("xpath=ancestor::div[contains(@class,'bg-brand-700/5')][1]");
    await form.getByPlaceholder("Payee").fill("E2E Delete Cafe");
    await form.locator("select").selectOption({ label: name });
    await form.locator('input[placeholder="0.00"][class*="text-danger"]').fill("12.00");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator('input[value="E2E Delete Cafe"]')).toBeVisible();

    await page.goto(`/budget?month=${utcMonthKey()}`);
    const dialog = await openDeleteDialog(page, name);
    await expect(dialog).toContainText("Move 1 transaction");
    const confirm = dialog.getByRole("button", { name: "Delete category" });
    await expect(confirm).toBeDisabled();

    const select = dialog.getByLabel("Replacement category");
    await select.selectOption({ label: "Groceries" });
    await confirm.click();

    await expect(page.locator("main").getByText(name, { exact: true })).toHaveCount(0);
    await expect(page.locator("main").getByText("Groceries", { exact: true })).toBeVisible();
  });
});
