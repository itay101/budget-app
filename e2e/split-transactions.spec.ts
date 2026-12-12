import { test, expect, type Page } from "@playwright/test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Split transactions (#244 / ADR 0016): split a purchase across two
 * categories and see each category's Activity, list a line under a
 * category filter, and split off a Transfer line whose counterpart is
 * managed from the split. The spec uses its own accounts and category
 * group, and removes them afterwards so later specs start clean.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

const FOOD = "E2E Split Food";
const HOME = "E2E Split Home";
const CHECKING = "E2E Split Checking";
const SAVINGS = "E2E Split Savings";

let checkingId: string;
let savingsId: string;
let groupId: string;
let foodId: string;

test.beforeAll(async () => {
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  const group = await prisma.categoryGroup.create({
    data: {
      budgetId: budget.id,
      name: "E2E Split Group",
      sortOrder: 999,
      categories: { create: [{ name: FOOD, sortOrder: 0 }, { name: HOME, sortOrder: 1 }] },
    },
    include: { categories: true },
  });
  groupId = group.id;
  foodId = group.categories.find((c) => c.name === FOOD)!.id;
  checkingId = (await prisma.account.create({ data: { budgetId: budget.id, name: CHECKING, type: "CHECKING" } })).id;
  savingsId = (await prisma.account.create({ data: { budgetId: budget.id, name: SAVINGS, type: "SAVINGS" } })).id;
});

test.afterAll(async () => {
  await prisma.transaction.updateMany({
    where: { accountId: { in: [checkingId, savingsId] } },
    data: { transferTransactionId: null },
  });
  await prisma.account.deleteMany({ where: { id: { in: [checkingId, savingsId] } } });
  await prisma.categoryGroup.delete({ where: { id: groupId } }).catch(() => {});
  await prisma.$disconnect();
});

function newRow(page: Page) {
  return page
    .getByRole("button", { name: "Save and add another" })
    .locator("xpath=ancestor::div[contains(@class,'bg-brand-700/5')][1]");
}

function budgetRow(page: Page, name: string) {
  return page
    .getByText(name, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'grid-cols-2')][1]");
}

/**
 * Clicks Save and waits until the save has written `where`'s rows. A failed
 * save leaves the add row open with the action's error in red, which this
 * polls into the failure message. (The buttons' labels change to "…" while
 * pending, so they can't anchor the wait.)
 */
async function saveSplit(page: Page, where: Prisma.TransactionWhereInput) {
  await newRow(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () => {
      if ((await prisma.transaction.count({ where })) > 0) return "saved";
      const error = page.locator("p.bg-danger\\/10");
      return (await error.count()) > 0 ? `error: ${await error.first().textContent()}` : "saving";
    })
    .toBe("saved");
}

async function balance(accountId: string): Promise<number> {
  return (await prisma.account.findUniqueOrThrow({ where: { id: accountId } })).balance;
}

async function startSplit(page: Page, payee: string, outflow: string) {
  await page.goto(`/accounts/${checkingId}`);
  await page.getByRole("button", { name: "Add Transaction" }).click();
  const row = newRow(page);
  await row.getByPlaceholder("Payee").fill(payee);
  await row.locator('input[placeholder="0.00"][class*="text-danger"]').first().fill(outflow);
  await row.locator("select").first().selectOption({ label: "Split…" });
  await expect(row.getByTestId("split-line")).toHaveCount(2);
  return row;
}

test("split a purchase across two categories: each category gets its line", async ({ page }) => {
  const row = await startSplit(page, "E2E Split Store", "100");
  await row.getByLabel("Line category").nth(0).selectOption({ label: FOOD });
  await row.getByLabel("Line outflow").nth(0).fill("60");
  await row.getByLabel("Line category").nth(1).selectOption({ label: HOME });
  await expect(row.getByTestId("split-remaining")).toHaveText("Remaining: -$40.00");
  await expect(row.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await row.getByLabel("Line outflow").nth(1).fill("40");
  await expect(row.getByTestId("split-remaining")).toHaveText("Remaining: $0.00");
  await saveSplit(page, { accountId: checkingId, parentTransactionId: null });

  // One row in the register, shown as a split; the balance moves once.
  const saved = page.locator("div.border-b").filter({ has: page.locator('input[value="E2E Split Store"]') }).last();
  await expect(saved.locator("select").first()).toHaveValue("__split__");
  const parent = await prisma.transaction.findFirstOrThrow({
    where: { accountId: checkingId, parentTransactionId: null },
    include: { splitLines: { orderBy: { amount: "asc" } } },
  });
  expect(parent.amount).toBe(-100_000);
  expect(parent.categoryId).toBeNull();
  expect(parent.splitLines.map((l) => l.amount)).toEqual([-60_000, -40_000]);
  expect((await prisma.account.findUniqueOrThrow({ where: { id: checkingId } })).balance).toBe(-100_000);

  // Each category's Activity is its line.
  await page.goto("/budget");
  await expect(budgetRow(page, FOOD)).toContainText("-$60.00");
  await expect(budgetRow(page, HOME)).toContainText("-$40.00");

  // A category filter lists the matching line as its own row.
  await page.goto(`/accounts/all?category=${foodId}`);
  const lineRows = page.getByTestId("split-line-row");
  await expect(lineRows).toHaveCount(1);
  await expect(lineRows.first()).toContainText("E2E Split Store");
  await expect(lineRows.first()).toContainText("-$60.00");
});

test("a Transfer line adds its counterpart, which is managed from the split", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  const checkingBefore = await balance(checkingId);
  const row = await startSplit(page, "E2E Split Mixed", "50");
  await row.getByLabel("Line category").nth(0).selectOption({ label: FOOD });
  await row.getByLabel("Line outflow").nth(0).fill("30");
  await row.getByLabel("Line transfer").nth(1).selectOption({ label: `Transfer: ${SAVINGS}` });
  await row.getByLabel("Line outflow").nth(1).fill("20");
  await saveSplit(page, { accountId: savingsId });

  // On ↔ on: the counterpart has no category, and Savings' balance moves.
  const counterpart = await prisma.transaction.findFirstOrThrow({ where: { accountId: savingsId } });
  expect(counterpart.amount).toBe(20_000);
  expect(counterpart.categoryId).toBeNull();
  expect((await prisma.account.findUniqueOrThrow({ where: { id: savingsId } })).balance).toBe(20_000);

  await page.goto(`/accounts/${savingsId}`);
  const twin = page.locator(`input[value="Transfer: ${CHECKING}"]`);
  await expect(twin).toBeDisabled();
  await expect(page.getByText(`Part of a split in ${CHECKING}. Edit it there.`)).toBeVisible();

  // Deleting the split takes the counterpart with it.
  await page.goto(`/accounts/${checkingId}`);
  const mixed = page.locator("div.border-b").filter({ has: page.locator('input[value="E2E Split Mixed"]') }).last();
  await mixed.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator('input[value="E2E Split Mixed"]')).toHaveCount(0);
  expect(await prisma.transaction.count({ where: { accountId: savingsId } })).toBe(0);
  expect((await prisma.account.findUniqueOrThrow({ where: { id: savingsId } })).balance).toBe(0);
  expect(await balance(checkingId)).toBe(checkingBefore);
});

test("splitting an existing transaction folds its lines away once saved (#258)", async ({ page }) => {
  const memo = "E2E split existing";
  await prisma.transaction.create({
    data: { accountId: checkingId, date: new Date(), amount: -30_000, memo },
  });
  await prisma.account.update({ where: { id: checkingId }, data: { balance: { decrement: 30_000 } } });

  await page.goto(`/accounts/${checkingId}`);
  const row = page.locator("div.border-b").filter({ has: page.locator(`input[value="${memo}"]`) }).last();
  await row.locator("select").first().selectOption({ label: "Split…" });
  const lines = row.getByTestId("split-lines");
  await expect(lines).toBeVisible();
  await row.getByLabel("Line category").nth(0).selectOption({ label: FOOD });
  await row.getByLabel("Line outflow").nth(0).fill("20");
  await row.getByLabel("Line category").nth(1).selectOption({ label: HOME });
  await row.getByLabel("Line outflow").nth(1).fill("10");
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => prisma.transaction.count({ where: { parentTransaction: { accountId: checkingId, memo } } }))
    .toBe(2);

  // Saved: the lines fold away, and the toggle opens and closes them.
  await expect(lines).toHaveCount(0);
  await row.getByRole("button", { name: "Show 2 lines" }).click();
  await expect(row.getByTestId("split-line")).toHaveCount(2);
  await row.getByRole("button", { name: "Hide lines" }).click();
  await expect(lines).toHaveCount(0);
});
