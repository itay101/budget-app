import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Delete Category (#241, ADR 0012). The spec adds its own categories to
 * the shared seed budget's Utilities group and removes whatever is left of
 * them afterwards. Ready to Assign is checked as a change, not a fixed
 * amount, because other specs assign money too.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

const EMPTY = "E2E Delete No Transactions";
const MERGED = "E2E Delete Merged";
const REPLACEMENT = "E2E Delete Replacement";
const MEMO = "E2E delete category transaction";

function currentMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function utcMonthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** "$1,234.56" / "-$40.00" / "−$40.00" → cents. */
function cents(text: string): number {
  const negative = /^[-−]/.test(text.trim());
  const value = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
  return negative ? -value : value;
}

function pill(page: Page) {
  return page.getByRole("button", {
    name: /Ready to Assign|All Money Assigned|You assigned more than you have|Next month will start negative/,
  });
}

async function pillCents(page: Page): Promise<number> {
  return cents((await pill(page).locator("bdi").first().textContent()) ?? "");
}

/** Opens a category's inline rename row and its Delete dialog. */
async function openDeleteDialog(page: Page, name: string) {
  const nameCell = page
    .locator("div", { has: page.getByText(name, { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Rename or hide category" }) })
    .last();
  await nameCell.hover();
  await nameCell.getByRole("button", { name: "Rename or hide category" }).click();
  await page.getByRole("button", { name: "Delete category" }).click();
  const dialog = page.getByRole("dialog", { name: `Delete “${name}”?` });
  await expect(dialog).toBeVisible();
  return dialog;
}

let groupId: string;
let accountId: string;

async function cleanUp() {
  await prisma.transaction.deleteMany({ where: { memo: MEMO } });
  await prisma.category.deleteMany({
    where: { name: { in: [EMPTY, MERGED, REPLACEMENT] }, categoryGroupId: groupId },
  });
}

test.describe("Delete Category", () => {
  test.beforeAll(async () => {
    const budget = await prisma.budget.findFirstOrThrow({
      where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
      orderBy: { createdAt: "asc" },
    });
    const utilities = await prisma.category.findFirstOrThrow({
      where: { name: "Utilities", categoryGroup: { budgetId: budget.id } },
    });
    groupId = utilities.categoryGroupId;
    accountId = (
      await prisma.account.findFirstOrThrow({ where: { budgetId: budget.id, name: "Checking" } })
    ).id;
    await cleanUp();
  });

  test.afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  test("without transactions, its assignment returns to Ready to Assign", async ({ page }) => {
    const month = currentMonth();
    const category = await prisma.category.create({
      data: {
        name: EMPTY,
        categoryGroupId: groupId,
        sortOrder: 9_990,
        months: { create: { month, budgeted: 25_000 } },
      },
    });

    await page.goto(`/budget?month=${utcMonthKey(month)}`);
    const before = await pillCents(page);

    const dialog = await openDeleteDialog(page, EMPTY);
    // The amount sits in a left-to-right isolate (formatMilliunitsLtr).
    await expect(dialog).toContainText(/\$25\.00[\u2066-\u2069]* from 1 month returns to Ready to Assign/);
    await expect(dialog.getByRole("combobox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Delete category" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(EMPTY, { exact: true })).toHaveCount(0);
    await expect.poll(() => pillCents(page)).toBe(before + 2_500);
    expect(await prisma.category.findUnique({ where: { id: category.id } })).toBeNull();
    expect(await prisma.categoryMonth.count({ where: { categoryId: category.id } })).toBe(0);
  });

  test("with transactions, everything moves to a hidden replacement", async ({ page }) => {
    const month = currentMonth();
    const merged = await prisma.category.create({
      data: {
        name: MERGED,
        categoryGroupId: groupId,
        sortOrder: 9_991,
        months: { create: { month, budgeted: 50_000 } },
      },
    });
    const replacement = await prisma.category.create({
      data: {
        name: REPLACEMENT,
        categoryGroupId: groupId,
        sortOrder: 9_992,
        hidden: true,
        months: { create: { month, budgeted: 30_000 } },
      },
    });
    const transaction = await prisma.transaction.create({
      data: { accountId, categoryId: merged.id, date: month, amount: -10_000, memo: MEMO },
    });

    await page.goto(`/budget?month=${utcMonthKey(month)}`);
    const before = await pillCents(page);

    const dialog = await openDeleteDialog(page, MERGED);
    await expect(dialog).toContainText("Move 1 transaction and assignments to…");
    const submit = dialog.getByRole("button", { name: "Delete category" });
    await expect(submit).toBeDisabled();
    await dialog.getByRole("combobox").selectOption({ label: REPLACEMENT });
    await submit.click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(MERGED, { exact: true })).toHaveCount(0);
    // A merge keeps every month's total assigned, so Ready to Assign doesn't move.
    await expect.poll(() => pillCents(page)).toBe(before);

    expect(await prisma.category.findUnique({ where: { id: merged.id } })).toBeNull();
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } })).categoryId).toBe(
      replacement.id,
    );
    const replacementMonth = await prisma.categoryMonth.findUniqueOrThrow({
      where: { categoryId_month: { categoryId: replacement.id, month } },
    });
    expect(replacementMonth.budgeted).toBe(80_000);
  });
});
