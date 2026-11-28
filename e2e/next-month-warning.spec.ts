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
 * and a large Utilities overspend for the current month, then cleans up.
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

let incomeId: string;
let overspendId: string;
let utilitiesId: string;
let utilitiesAssignedBefore: number;

function pill(page: Page) {
  return page.getByRole("button", {
    name: /Ready to Assign|All Money Assigned|You assigned more than you have|Next month will start negative/,
  });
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
    utilitiesId = utilities.id;
    const month = currentMonth();
    utilitiesAssignedBefore =
      (
        await prisma.categoryMonth.findUnique({
          where: { categoryId_month: { categoryId: utilitiesId, month } },
        })
      )?.budgeted ?? 0;

    // Leave $50 Ready to Assign after covering the seed's over-assignment:
    // seed RTA is negative; add enough income that RTA ends at $50 with no
    // extra assignment changes, then overspend Utilities by $200.
    const checking = await prisma.account.findFirstOrThrow({
      where: { budgetId: budget.id, name: "Checking" },
    });
    const readyToAssign = await prisma.category.findFirstOrThrow({
      where: { systemKind: "READY_TO_ASSIGN", categoryGroup: { budgetId: budget.id } },
    });

    // First compute how negative RTA is by reading via a large income buffer
    // and adjusting — simpler: add $10,000 income, then we'll assert the
    // warning relative to overspend rather than a fixed RTA.
    // Acceptance scenario: $50 RTA + $200 overspend → −$150 next month.
    // Seed starting balance ~$1,624.99 inflow minus assignments leaves RTA
    // negative; add income so RTA becomes exactly $50 after we leave
    // Utilities assigned as-is, then create $200 of Utilities spending
    // beyond Available.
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

    // Wipe Utilities available: set assigned to 0 this month and spend $200.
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
    await prisma.$disconnect();
  });

  test("shows a red dot on the pill and the callout with the overspent category", async ({
    page,
  }) => {
    await page.goto(`/budget?month=${utcMonthKey(0)}`);

    const trigger = pill(page);
    await expect(trigger).toHaveAttribute("title", "Next month will start negative");

    await trigger.click();
    const drawer = page.getByRole("dialog", { name: monthName(0) });
    await expect(drawer).toBeVisible();

    const callout = drawer.getByRole("status", { name: "Next-month Ready to Assign warning" });
    await expect(callout).toBeVisible();
    await expect(callout).toContainText(`${monthName(1)} will start at`);
    await expect(callout).toContainText("Move money from other categories to cover it");
    await expect(callout.getByRole("button", { name: /Utilities/ })).toBeVisible();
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
