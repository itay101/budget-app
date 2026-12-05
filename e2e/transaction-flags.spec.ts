import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Transaction flags (#245): flag a row, name the color, filter by it, and
 * bulk-flag the rest from the selection bar. The spec uses its own
 * off-budget account (no categories, so nothing touches the budget page)
 * and removes it and the color name afterwards so later specs start clean.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

let budgetId: string;
let accountId: string;
const MEMOS = ["E2E flag A", "E2E flag B", "E2E flag C"];

test.beforeAll(async () => {
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  budgetId = budget.id;
  const account = await prisma.account.create({
    data: {
      budgetId,
      name: "E2E Flags",
      type: "OTHER",
      onBudget: false,
      balance: -60_000,
    },
  });
  accountId = account.id;
  // Newest first in the list: A, then B, then C.
  await prisma.transaction.createMany({
    data: MEMOS.map((memo, i) => ({
      accountId,
      date: new Date(Date.UTC(2026, 10, 20 - i)),
      amount: -20_000,
      memo,
    })),
  });
});

test.afterAll(async () => {
  await prisma.transaction.deleteMany({ where: { accountId } });
  await prisma.account.delete({ where: { id: accountId } }).catch(() => {});
  await prisma.budgetFlagName.deleteMany({ where: { budgetId } });
  await prisma.$disconnect();
});

/** The desktop memo inputs currently listed (the mobile cards are hidden). */
function memoInputs(page: Page) {
  return page.locator('input[placeholder="Memo"]').filter({ visible: true });
}

function picker(page: Page) {
  return page.getByRole("dialog", { name: "Flag" });
}

test("flag a transaction, name its color, filter by it, and bulk-flag the rest", async ({
  page,
}) => {
  await page.goto(`/accounts/${accountId}`);
  await expect(memoInputs(page)).toHaveCount(3);
  await expect(memoInputs(page).first()).toHaveValue(MEMOS[0]);

  // Flag row A red.
  await page.getByRole("button", { name: "Add flag" }).filter({ visible: true }).first().click();
  await picker(page).getByRole("button", { name: "Red", exact: true }).click();
  await expect(page.getByRole("button", { name: "Flag: Red" }).filter({ visible: true })).toHaveCount(1);

  // Name the red flag "Reimburse".
  await page.getByRole("button", { name: "Flag: Red" }).filter({ visible: true }).click();
  await picker(page).getByRole("button", { name: "Edit names" }).click();
  const redName = picker(page).getByLabel("Name for Red flag");
  await redName.fill("Reimburse");
  await redName.press("Enter");
  await expect
    .poll(async () => (await prisma.budgetFlagName.findUnique({
      where: { budgetId_color: { budgetId, color: "RED" } },
    }))?.name)
    .toBe("Reimburse");
  await picker(page).getByRole("button", { name: "Done" }).click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Flag: Reimburse" }).filter({ visible: true }),
  ).toHaveCount(1);

  // Filter by the named color: only row A is left.
  await page.getByLabel("Filter by flag").selectOption({ label: "Reimburse" });
  await expect(page).toHaveURL(/[?&]flag=red\b/);
  await expect(memoInputs(page)).toHaveCount(1);
  await expect(memoInputs(page).first()).toHaveValue(MEMOS[0]);

  // Back to everything, then bulk-flag B and C blue.
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(memoInputs(page)).toHaveCount(3);
  const checkboxes = page.getByLabel("Select transaction").filter({ visible: true });
  await checkboxes.nth(1).check();
  await checkboxes.nth(2).check();
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.getByRole("button", { name: "Flag…" }).click();
  await picker(page).getByRole("button", { name: "Blue", exact: true }).click();
  await expect(page.getByText("2 selected")).toBeHidden();
  await expect(page.getByRole("button", { name: "Flag: Blue" }).filter({ visible: true })).toHaveCount(2);

  // Flagged shows all three; Unflagged shows none.
  await page.getByLabel("Filter by flag").selectOption({ label: "Flagged" });
  await expect(page).toHaveURL(/[?&]flag=flagged\b/);
  await expect(memoInputs(page)).toHaveCount(3);
  await page.getByLabel("Filter by flag").selectOption({ label: "Unflagged" });
  await expect(page.getByText("No transactions match the selected filters.")).toBeVisible();

  const rows = await prisma.transaction.findMany({
    where: { accountId },
    orderBy: { date: "desc" },
    select: { memo: true, flag: true },
  });
  expect(rows).toEqual([
    { memo: MEMOS[0], flag: "RED" },
    { memo: MEMOS[1], flag: "BLUE" },
    { memo: MEMOS[2], flag: "BLUE" },
  ]);

  // Flags are presentational: the account balance didn't move.
  const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
  expect(account.balance).toBe(-60_000);
});
