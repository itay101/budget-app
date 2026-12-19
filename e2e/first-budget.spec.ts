import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * A User with no accessible Budget is asked their language and currency
 * (#331) instead of getting a silent "My Budget" in dollars, and lands on
 * a first Budget made in their answer.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

const NEWCOMER_ID = "00000000-0000-0000-0000-000000000031";
const NEWCOMER_EMAIL = "newcomer@example.com";

test.describe("first budget", () => {
  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test("asks language and currency, then opens a budget made in them", async ({ page }) => {
    await prisma.user.upsert({
      where: { id: NEWCOMER_ID },
      create: { id: NEWCOMER_ID, email: NEWCOMER_EMAIL },
      update: {},
    });

    await page.goto(`/api/e2e-test-login?userId=${NEWCOMER_ID}`);
    await page.goto("/budget");
    await expect(page).toHaveURL(/\/start$/);

    await page.getByRole("combobox").first().selectOption("he");
    await page.getByRole("combobox").nth(1).selectOption("ILS");
    await page.getByRole("button").click();

    await expect(page).toHaveURL(/\/budget$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const budget = await prisma.budget.findFirstOrThrow({ where: { ownerId: NEWCOMER_ID, deleted: false } });
    expect(budget.currency).toBe("ILS");
    expect(budget.name).toBe("התקציב שלי");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: NEWCOMER_ID } });
    expect(user.locale).toBe("he");
  });
});
