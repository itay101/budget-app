import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * The Getting started checklist's optional statement step (#345, plan
 * #336): it opens the Statement Tool, offers to pick up an analysis saved
 * on the Budget (ADR 0032), and isn't counted in the checklist's progress.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

const FRESH_ID = "00000000-0000-0000-0000-000000000345";
const FRESH_EMAIL = "statement-step-checklist@example.com";

test.describe("getting started statement step", () => {
  test.afterAll(async () => {
    const budgets = await prisma.budget.findMany({ where: { ownerId: FRESH_ID }, select: { id: true } });
    await prisma.statementAnalysis.deleteMany({ where: { budgetId: { in: budgets.map((b) => b.id) } } });
    await prisma.$disconnect();
  });

  test("the optional step opens the statement tool and offers a saved analysis", async ({ page }) => {
    await prisma.user.upsert({
      where: { id: FRESH_ID },
      create: { id: FRESH_ID, email: FRESH_EMAIL, locale: "en" },
      update: {},
    });

    await page.goto(`/api/e2e-test-login?userId=${FRESH_ID}`);
    await page.goto("/budget");
    await page.getByRole("combobox").first().selectOption("en");
    await page.getByRole("combobox").nth(1).selectOption("USD");
    await page.getByRole("button").click();
    await expect(page).toHaveURL(/\/budget$/);

    const checklist = page.getByRole("region", { name: "Getting started" });
    await expect(checklist.getByText("Get suggestions from your bank statement")).toBeVisible();
    await expect(checklist.getByText("Optional", { exact: true })).toBeVisible();
    await expect(checklist.getByText("1 of 3 steps to a working budget")).toBeVisible();

    await checklist.getByRole("link", { name: "Open the statement tool" }).click();
    await expect(page).toHaveURL(/\/statements$/);
    await expect(page.getByRole("heading", { name: "Suggest from statements" })).toBeVisible();

    // A saved analysis on the Budget turns the step into a pick-up.
    const budget = await prisma.budget.findFirstOrThrow({ where: { ownerId: FRESH_ID, deleted: false } });
    await prisma.statementAnalysis.upsert({
      where: { budgetId: budget.id },
      create: {
        budgetId: budget.id,
        data: { version: 1, step: "spending", months: 6, payees: [], groups: {}, sorted: true, goals: [] },
      },
      update: {},
    });
    await page.goto("/budget");
    await expect(checklist.getByText("You have an analysis saved.", { exact: false })).toBeVisible();
    await expect(checklist.getByRole("link", { name: "Pick up the analysis" })).toHaveAttribute("href", "/statements");
  });
});
