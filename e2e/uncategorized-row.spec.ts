import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * Pinned Uncategorized row on `/budget` (#225). Creates an on-budget
 * uncategorized outflow, checks the row, its count and its link, then
 * removes the transaction so later specs don't inherit it.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const PAYEE = "E2E Uncategorized Cafe";

function utcMonthKey(offset = 0) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function uncategorizedSection(page: Page) {
  return page.getByTestId("uncategorized-section");
}

test.describe("Uncategorized budget row", () => {
  test.afterAll(async () => {
    await prisma.transaction.deleteMany({
      where: { payee: { name: PAYEE } },
    });
    await prisma.payee.deleteMany({ where: { name: PAYEE } });
    await prisma.$disconnect();
  });

  test("shows the pinned row with count and links to this month's uncategorized list", async ({
    page,
  }) => {
    const month = utcMonthKey(0);

    await page.goto("/budget");
    await page.waitForLoadState("networkidle");
    // Seed has no on-budget uncategorized activity, so the row stays hidden.
    await expect(uncategorizedSection(page)).toHaveCount(0);

    await page.getByRole("link", { name: "Checking" }).click();
    await page.getByRole("button", { name: "Add Transaction" }).click();
    const newRow = page
      .getByRole("button", { name: "Save and add another" })
      .locator("xpath=ancestor::div[contains(@class,'bg-brand-700/5')][1]");
    await newRow.getByPlaceholder("Payee").fill(PAYEE);
    await newRow
      .locator('input[placeholder="0.00"][class*="text-danger"]')
      .fill("7.50");
    // Leave category on the empty "Uncategorized" option.
    await expect(newRow.locator("select option:checked")).toHaveText("Uncategorized");
    await newRow.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(`input[value="${PAYEE}"]`)).toBeVisible();

    await page.goto(`/budget?month=${month}`);
    await page.waitForLoadState("networkidle");

    const section = uncategorizedSection(page);
    await expect(section).toBeVisible();
    // Pinned above the first user group ("Immediate Obligations" in the seed).
    const pinnedAbove = await section.evaluate((el) => {
      const groupName = [...document.querySelectorAll("bdi")].find(
        (node) => node.textContent === "Immediate Obligations",
      );
      return (
        !!groupName &&
        !!(el.compareDocumentPosition(groupName) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
    });
    expect(pinnedAbove).toBe(true);

    await expect(section.getByText("1 need a category")).toBeVisible();
    await expect(section.getByTitle("Categorize these transactions instead of budgeting here")).toHaveText(
      "—",
    );
    // Activity and Available both show this month's −$7.50; Available is red.
    await expect(section.getByRole("link", { name: "-$7.50" })).toBeVisible();
    await expect(section.locator(".text-danger")).toHaveText("-$7.50");
    await expect(section.locator('input[type="number"]')).toHaveCount(0);

    // Still pinned under a quick filter that matches no categories.
    await page.goto(`/budget?month=${month}&filter=snoozed`);
    await page.waitForLoadState("networkidle");
    await expect(uncategorizedSection(page)).toBeVisible();
    await expect(uncategorizedSection(page).getByText("1 need a category")).toBeVisible();

    await page.goto(`/budget?month=${month}`);
    await uncategorizedSection(page).getByRole("link", { name: "Uncategorized", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/accounts/all\\?.*category=__uncategorized__`));
    await expect(page).toHaveURL(new RegExp(`from=${month}-01`));
    await expect(page.locator(`input[value="${PAYEE}"]`)).toBeVisible();
  });
});
