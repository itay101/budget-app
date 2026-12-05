import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Scheduled Transactions (#243 / ADR 0015): create a repeating schedule
 * from the add row, enter it early, delete it; and a schedule already due
 * is entered, once per occurrence, when the register loads. The spec uses
 * its own off-budget account (no categories, so nothing touches the budget
 * page) and removes it afterwards so later specs start clean.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

let budgetId: string;
let accountId: string;

function utcDay(offsetDays: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
}

test.beforeAll(async () => {
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  budgetId = budget.id;
  const account = await prisma.account.create({
    data: { budgetId, name: "E2E Scheduled", type: "OTHER", onBudget: false },
  });
  accountId = account.id;
});

test.afterAll(async () => {
  await prisma.scheduledTransaction.deleteMany({ where: { accountId } });
  await prisma.transaction.deleteMany({ where: { accountId } });
  await prisma.account.delete({ where: { id: accountId } }).catch(() => {});
  await prisma.$disconnect();
});

function scheduledRows(page: Page) {
  return page.getByTestId("scheduled-row");
}

function visible(page: Page, placeholder: string) {
  return page.locator(`input[placeholder="${placeholder}"]`).filter({ visible: true });
}

test("create a monthly schedule, enter it now, then delete it", async ({ page }) => {
  await page.goto(`/accounts/${accountId}`);
  await expect(page.getByText("No transactions yet.")).toBeVisible();
  await expect(scheduledRows(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Add Transaction" }).click();
  // Tomorrow, so nothing is due yet.
  const tomorrow = utcDay(1).toISOString().slice(0, 10);
  await page.locator('input[type="date"]').filter({ visible: true }).first().fill(tomorrow);
  await visible(page, "Payee").first().fill("E2E Gym");
  await visible(page, "Memo").first().fill("E2E membership");
  // Inflow then Outflow in the new row.
  await visible(page, "0.00").nth(1).fill("30");
  await page.getByLabel("Repeat").selectOption("MONTHLY");
  await expect(page.getByText("Saves as scheduled")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // Listed as scheduled; nothing entered, the balance is untouched.
  await expect(scheduledRows(page)).toHaveCount(1);
  await expect(scheduledRows(page).first()).toContainText("E2E Gym");
  await expect(scheduledRows(page).first()).toContainText("Monthly");
  await expect(page.getByText("No transactions yet.")).toBeVisible();
  expect(await prisma.transaction.count({ where: { accountId } })).toBe(0);
  expect((await prisma.account.findUniqueOrThrow({ where: { id: accountId } })).balance).toBe(0);
  const before = await prisma.scheduledTransaction.findFirstOrThrow({ where: { accountId } });
  expect(before.nextDate.toISOString().slice(0, 10)).toBe(tomorrow);

  // Enter now: a transaction dated today, and the schedule moves a month on.
  await scheduledRows(page).first().getByRole("button", { name: "Enter now" }).click();
  await expect(visible(page, "Memo")).toHaveCount(1);
  await expect(visible(page, "Memo").first()).toHaveValue("E2E membership");
  const entered = await prisma.transaction.findFirstOrThrow({ where: { accountId } });
  expect(entered.date.toISOString().slice(0, 10)).toBe(utcDay(0).toISOString().slice(0, 10));
  expect(entered.amount).toBe(-30_000);
  const after = await prisma.scheduledTransaction.findFirstOrThrow({ where: { accountId } });
  expect(after.nextDate.getTime()).toBeGreaterThan(before.nextDate.getTime());

  // Delete the schedule; the entered transaction stays.
  page.once("dialog", (dialog) => dialog.accept());
  await scheduledRows(page).first().getByRole("button", { name: "Delete scheduled transaction" }).click();
  await expect(scheduledRows(page)).toHaveCount(0);
  expect(await prisma.transaction.count({ where: { accountId } })).toBe(1);
});

test("a schedule that's already due is entered once per occurrence on load", async ({ page }) => {
  await prisma.transaction.deleteMany({ where: { accountId } });
  await prisma.account.update({ where: { id: accountId }, data: { balance: 0 } });
  const start = utcDay(-2);
  await prisma.scheduledTransaction.create({
    data: {
      budgetId,
      accountId,
      amount: -5_000,
      memo: "E2E daily",
      frequency: "DAILY",
      anchorDate: start,
      nextDate: start,
      createdById: E2E_TEST_USER_ID,
    },
  });

  await page.goto(`/accounts/${accountId}`);
  // Two days ago, yesterday and today.
  await expect(visible(page, "Memo")).toHaveCount(3);
  await expect(scheduledRows(page)).toHaveCount(1);

  // Reloading enters nothing more.
  await page.reload();
  await expect(visible(page, "Memo")).toHaveCount(3);
  expect(await prisma.transaction.count({ where: { accountId, memo: "E2E daily" } })).toBe(3);
  expect((await prisma.account.findUniqueOrThrow({ where: { id: accountId } })).balance).toBe(-15_000);
  const schedule = await prisma.scheduledTransaction.findFirstOrThrow({ where: { accountId } });
  expect(schedule.nextDate.toISOString()).toBe(utcDay(1).toISOString());
});
