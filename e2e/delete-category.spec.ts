import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";
import { currentBudgetMonth } from "../src/lib/budgetMonth";

/**
 * Hard-delete a category (ADR 0012, #241). Runs on its own disposable
 * budget (DKK) so seeded My Budget / Checking / Groceries stay untouched
 * for later specs. Option labels use bidi isolates, so replacements are
 * selected by value, not `{ label }`.
 */

const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const BUDGET_NAME = "E2E Delete Category";
const CURRENCY = "DKK";
const SOURCE = "E2E Delete Source";
const REPLACEMENT = "E2E Delete Replacement";
/** Same name as `CURRENT_BUDGET_COOKIE` in src/lib/budget.ts — keep literal
 * here so this file doesn't import Next.js server modules into Playwright. */
const BUDGET_COOKIE = "budgetId";
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100";

function utcMonthKey() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function pointCookieAtMyBudget(page: Page) {
  const myBudget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    select: { id: true },
  });
  await page.context().addCookies([
    { name: BUDGET_COOKIE, value: myBudget.id, url: BASE_URL },
  ]);
}

function rowContaining(page: Page, name: string) {
  return page
    .locator("main")
    .getByText(name, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'grid-cols-2')][1]");
}

async function wipeBudget() {
  await prisma.budget.deleteMany({
    where: { name: BUDGET_NAME, ownerId: E2E_TEST_USER_ID },
  });
}

async function seedDisposableBudget() {
  await wipeBudget();
  const month = currentBudgetMonth();
  const budget = await prisma.budget.create({
    data: {
      name: BUDGET_NAME,
      currency: CURRENCY,
      ownerId: E2E_TEST_USER_ID,
      categoryGroups: {
        create: [
          {
            name: "Inflow",
            sortOrder: -1,
            systemKind: "INFLOW",
            categories: {
              create: {
                name: "Inflow: Ready to Assign",
                sortOrder: 0,
                systemKind: "READY_TO_ASSIGN",
              },
            },
          },
          {
            name: "Everyday",
            sortOrder: 0,
            categories: {
              create: [
                { name: SOURCE, sortOrder: 0 },
                { name: REPLACEMENT, sortOrder: 1 },
              ],
            },
          },
        ],
      },
      accounts: {
        create: { name: "Checking", type: "CHECKING", onBudget: true, balance: 500_000 },
      },
    },
    include: {
      categoryGroups: { include: { categories: true } },
      accounts: true,
    },
  });

  const rta = budget.categoryGroups
    .flatMap((g) => g.categories)
    .find((c) => c.systemKind === "READY_TO_ASSIGN")!;
  const checking = budget.accounts[0]!;
  await prisma.transaction.create({
    data: {
      accountId: checking.id,
      categoryId: rta.id,
      date: month,
      amount: 500_000,
      memo: "Starting balance",
      cleared: "RECONCILED",
    },
  });

  const source = budget.categoryGroups
    .flatMap((g) => g.categories)
    .find((c) => c.name === SOURCE)!;
  const replacement = budget.categoryGroups
    .flatMap((g) => g.categories)
    .find((c) => c.name === REPLACEMENT)!;

  return { budget, checking, source, replacement, rta };
}

async function switchToDisposableBudget(page: Page) {
  await page.goto(`/budget?month=${utcMonthKey()}`);
  const switcher = page.getByRole("button", { name: / \(.+\)$/ }).first();
  await switcher.click();
  await page.getByRole("button", { name: BUDGET_NAME, exact: true }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${BUDGET_NAME} \\(`) })).toBeVisible();
  await expect(rowContaining(page, SOURCE)).toBeVisible();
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

/** Option text is wrapped in bidi isolates; select by value instead of label. */
async function selectReplacement(dialog: ReturnType<Page["getByRole"]>, categoryId: string) {
  const select = dialog.getByLabel("Replacement category");
  await expect(select.locator(`option[value="${categoryId}"]`)).toHaveCount(1);
  await select.selectOption(categoryId);
}

test.describe("delete category", () => {
  let fixture: Awaited<ReturnType<typeof seedDisposableBudget>>;

  test.beforeAll(async () => {
    fixture = await seedDisposableBudget();
  });

  test.afterEach(async ({ page }) => {
    // Later specs share storageState's budget cookie — put them back on
    // the seeded My Budget before this disposable one is wiped.
    await pointCookieAtMyBudget(page);
  });

  test.afterAll(async () => {
    await wipeBudget();
    await prisma.$disconnect();
  });

  test("assignments with no transactions return to Ready to Assign", async ({ page }) => {
    const month = currentBudgetMonth();
    await prisma.categoryMonth.upsert({
      where: {
        categoryId_month: { categoryId: fixture.source.id, month },
      },
      create: { categoryId: fixture.source.id, month, budgeted: 40_000 },
      update: { budgeted: 40_000 },
    });

    await switchToDisposableBudget(page);
    await expect(rowContaining(page, SOURCE).getByTitle("Move money")).toContainText("40.00");

    const dialog = await openDeleteDialog(page, SOURCE);
    await expect(dialog).toContainText("Ready to Assign");
    await expect(dialog.getByLabel("Replacement category")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Delete category" }).click();

    await expect(page.locator("main").getByText(SOURCE, { exact: true })).toHaveCount(0);
    await expect(rowContaining(page, REPLACEMENT)).toBeVisible();
  });

  test("transactions require a replacement category", async ({ page }) => {
    // Recreate the source category — the previous test deleted it.
    const group = await prisma.categoryGroup.findFirstOrThrow({
      where: { budgetId: fixture.budget.id, name: "Everyday" },
    });
    const source = await prisma.category.create({
      data: { categoryGroupId: group.id, name: SOURCE, sortOrder: 0 },
    });
    fixture = { ...fixture, source };

    await prisma.transaction.create({
      data: {
        accountId: fixture.checking.id,
        categoryId: source.id,
        date: currentBudgetMonth(),
        amount: -12_000,
        memo: "E2E Delete Cafe",
      },
    });
    await prisma.account.update({
      where: { id: fixture.checking.id },
      data: { balance: { increment: -12_000 } },
    });

    await switchToDisposableBudget(page);
    const dialog = await openDeleteDialog(page, SOURCE);
    await expect(dialog).toContainText("Move 1 transaction");
    const confirm = dialog.getByRole("button", { name: "Delete category" });
    await expect(confirm).toBeDisabled();

    await selectReplacement(dialog, fixture.replacement.id);
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(page.locator("main").getByText(SOURCE, { exact: true })).toHaveCount(0);
    await expect(rowContaining(page, REPLACEMENT)).toBeVisible();
  });
});
