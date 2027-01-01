import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Next-Month Warning (#226): red dot on the Ready to Assign pill and a
 * callout in the drawer when this month is ≥ $0 but next month would start
 * negative from cash overspending.
 *
 * The seed's Ready to Assign is already negative, so this spec adds income
 * and a $200 Utilities overspend, then assigns away excess Ready to Assign
 * until $50 remains (acceptance: $50 left, $200 overspent → −$150 next).
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

function currentMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function monthName(offset: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toLocaleString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
}

function utcMonthKey(offset: number) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** "$1,234.56" / "-$40.00" / "−$40.00" → cents. */
function cents(text: string): number {
  const negative = /^[-−]/.test(text.trim());
  const value = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
  return negative ? -value : value;
}

let incomeId: string;
let overspendId: string;
let utilitiesId: string;
let utilitiesAssignedBefore: number;
let rentId: string;
let rentAssignedBefore: number;
/** A category holding exactly $200, the source for covering Utilities. */
let coverId: string;

function pill(page: Page) {
  return page.getByRole("button", {
    name: /Ready to Assign|All Money Assigned|You assigned more than you have|Next month will start negative/,
  });
}

async function pillCents(page: Page): Promise<number> {
  const amount = (await pill(page).locator("bdi").first().textContent()) ?? "";
  return cents(amount);
}

/**
 * Assigns the excess to Rent/Mortgage so $50 is left to assign, giving
 * next month = $50 − $200 = −$150. Each test calls it, so a retry that
 * reruns only one test still starts from $50.
 */
async function leaveFiftyToAssign(page: Page) {
  await page.goto(`/budget?month=${utcMonthKey(0)}`);
  const leaveCents = 5_000;
  const before = await pillCents(page);
  if (before === leaveCents) return;
  const month = currentMonth();
  const rentNow =
    (await prisma.categoryMonth.findUnique({ where: { categoryId_month: { categoryId: rentId, month } } }))
      ?.budgeted ?? 0;
  const budgeted = rentNow + (before - leaveCents) * 10;
  await prisma.categoryMonth.upsert({
    where: { categoryId_month: { categoryId: rentId, month } },
    create: { categoryId: rentId, month, budgeted },
    update: { budgeted },
  });
  await page.reload();
  await expect.poll(() => pillCents(page)).toBe(leaveCents);
}

test.describe("Next-Month Warning", () => {
  test.beforeAll(async () => {
    const budget = await prisma.budget.findFirstOrThrow({
      where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
      orderBy: { createdAt: "asc" },
    });
    const utilities = await prisma.category.findFirstOrThrow({
      where: { name: "Utilities", categoryGroup: { budgetId: budget.id } },
    });
    const rent = await prisma.category.findFirstOrThrow({
      where: { name: "Rent/Mortgage", categoryGroup: { budgetId: budget.id } },
    });
    utilitiesId = utilities.id;
    rentId = rent.id;
    const month = currentMonth();
    // The first test sets Ready to Assign to $50 whatever this assigns.
    const cover = await prisma.category.create({
      data: {
        name: "E2E Warning Cover",
        categoryGroupId: utilities.categoryGroupId,
        sortOrder: 9_999,
        months: { create: { month, budgeted: 200_000 } },
      },
    });
    coverId = cover.id;
    utilitiesAssignedBefore =
      (
        await prisma.categoryMonth.findUnique({
          where: { categoryId_month: { categoryId: utilitiesId, month } },
        })
      )?.budgeted ?? 0;
    rentAssignedBefore =
      (
        await prisma.categoryMonth.findUnique({
          where: { categoryId_month: { categoryId: rentId, month } },
        })
      )?.budgeted ?? 0;

    const checking = await prisma.account.findFirstOrThrow({
      where: { budgetId: budget.id, name: "Checking" },
    });
    const readyToAssign = await prisma.category.findFirstOrThrow({
      where: { systemKind: "READY_TO_ASSIGN", categoryGroup: { budgetId: budget.id } },
    });

    // Enough income that Ready to Assign flips positive after the seed's
    // over-assignment; the test then assigns down to $50.
    const income = await prisma.transaction.create({
      data: {
        accountId: checking.id,
        categoryId: readyToAssign.id,
        date: month,
        amount: 5_000_000,
        memo: "E2E next-month warning income",
      },
    });
    incomeId = income.id;

    // $200 cash overspend on Utilities this month.
    await prisma.categoryMonth.upsert({
      where: { categoryId_month: { categoryId: utilitiesId, month } },
      create: { categoryId: utilitiesId, month, budgeted: 0 },
      update: { budgeted: 0 },
    });
    const overspend = await prisma.transaction.create({
      data: {
        accountId: checking.id,
        categoryId: utilitiesId,
        date: month,
        amount: -200_000,
        memo: "E2E next-month warning overspend",
      },
    });
    overspendId = overspend.id;
  });

  test.afterAll(async () => {
    const month = currentMonth();
    await prisma.transaction.delete({ where: { id: overspendId } });
    await prisma.transaction.delete({ where: { id: incomeId } });
    await prisma.categoryMonth.update({
      where: { categoryId_month: { categoryId: utilitiesId, month } },
      data: { budgeted: utilitiesAssignedBefore },
    });
    await prisma.categoryMonth.upsert({
      where: { categoryId_month: { categoryId: rentId, month } },
      create: { categoryId: rentId, month, budgeted: rentAssignedBefore },
      update: { budgeted: rentAssignedBefore },
    });
    await prisma.categoryMonth.deleteMany({ where: { categoryId: coverId } });
    await prisma.category.delete({ where: { id: coverId } });
    await prisma.$disconnect();
  });

  test("shows a red dot on the pill and the callout with the overspent category", async ({
    page,
  }) => {
    await leaveFiftyToAssign(page);

    const trigger = pill(page);
    await expect(trigger).toHaveAttribute("title", "Next month will start negative");

    await trigger.click();
    const drawer = page.getByRole("dialog", { name: monthName(0) });
    await expect(drawer).toBeVisible();

    const callout = drawer.getByRole("status", { name: "Next-month Ready to Assign warning" });
    await expect(callout).toBeVisible();
    await expect(callout).toContainText(`${monthName(1)} will start at -$150.00`);
    await expect(callout).toContainText("Move money from other categories to cover it");
    await expect(callout.getByRole("button", { name: /Utilities/ })).toBeVisible();
  });

  test("covering the overspend from another category clears it, and Escape keeps the drawer open", async ({
    page,
  }) => {
    await leaveFiftyToAssign(page);
    const trigger = pill(page);
    await expect(trigger).toHaveAttribute("title", "Next month will start negative");
    await trigger.click();
    const drawer = page.getByRole("dialog", { name: monthName(0) });
    const callout = drawer.getByRole("status", { name: "Next-month Ready to Assign warning" });

    // Escape closes the Move Money popover opened from the callout, not the drawer.
    await callout.getByRole("button", { name: /Utilities/ }).click();
    const popover = page.getByRole("dialog", { name: "Move money for Utilities" });
    await expect(popover.getByRole("radiogroup")).toHaveCount(0);
    await expect(popover.getByLabel("From")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(drawer).toBeVisible();

    // Moving $200 in from another category clears the warning.
    await callout.getByRole("button", { name: /Utilities/ }).click();
    await popover.getByLabel("Amount").fill("200");
    await popover.getByLabel("From").selectOption(coverId);
    await popover.getByRole("button", { name: "Move" }).click();

    await expect(callout).toHaveCount(0);
    await expect(trigger).not.toHaveAttribute("title", "Next month will start negative");
  });

  test("does not show the warning in a past month", async ({ page }) => {
    await page.goto(`/budget?month=${utcMonthKey(-1)}`);
    const trigger = pill(page);
    await expect(trigger).not.toHaveAttribute("title", "Next month will start negative");

    await trigger.click();
    const drawer = page.getByRole("dialog", { name: monthName(-1) });
    await expect(
      drawer.getByRole("status", { name: "Next-month Ready to Assign warning" }),
    ).toHaveCount(0);
  });
});
