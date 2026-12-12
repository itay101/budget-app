import { test, expect, type Page } from "@playwright/test";

/**
 * Reflect: Spending Breakdown and Trends (#246). Read-only against the
 * seed: Groceries has this month's "Weekly shop" ($84.99) and Utilities
 * has last month's $40 bill, both under Immediate Obligations. Earlier
 * specs may add spending of their own, so amounts are checked against
 * each other rather than as fixed figures, except where only the seed
 * can be in play.
 */

function spendingTable(page: Page) {
  return page.getByRole("table");
}

function tableRow(page: Page, name: string) {
  return spendingTable(page).getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
}

test("the sidebar's Reflect link opens the Spending report", async ({ page }) => {
  await page.goto("/budget");
  await page.getByRole("link", { name: "Reflect", exact: true }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/reflect\/spending$/);
  await expect(page.getByRole("heading", { name: "Reflect", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Spending" })).toHaveAttribute("aria-current", "page");
  // The default range is the last 6 months.
  await expect(page.getByRole("link", { name: "Last 6 months" })).toHaveAttribute("aria-current", "true");
});

test("last 3 months lists the seeded spending by category", async ({ page }) => {
  await page.goto("/reflect/spending?range=3m");
  await expect(page.getByRole("heading", { name: "By category and month" })).toBeVisible();
  await expect(tableRow(page, "Immediate Obligations")).toBeVisible();
  await expect(tableRow(page, "Groceries")).toBeVisible();
  await expect(tableRow(page, "Utilities")).toBeVisible();
  // Income (Inflow: Ready to Assign) is never spending.
  await expect(page.getByText("Inflow: Ready to Assign")).toHaveCount(0);
});

test("this month leaves out last month's Utilities bill", async ({ page }) => {
  await page.goto("/reflect/spending");
  await page.getByRole("link", { name: "This month" }).click();
  await expect(page).toHaveURL(/range=this-month/);
  await expect(tableRow(page, "Groceries")).toBeVisible();
  await expect(tableRow(page, "Utilities")).toHaveCount(0);
});

test("the category filter narrows the report and Clear filters restores it", async ({ page }) => {
  await page.goto("/reflect/spending?range=3m");
  await page.getByText("All categories").click();
  await page.getByRole("group", { name: "Immediate Obligations" }).getByLabel("Groceries").check();
  await page.getByRole("button", { name: "Apply" }).click();

  await expect(page).toHaveURL(/category=/);
  await expect(page.getByText("1 category", { exact: true })).toBeVisible();
  await expect(tableRow(page, "Groceries")).toBeVisible();
  await expect(tableRow(page, "Utilities")).toHaveCount(0);

  // Keeping the category while switching range keeps the filter.
  await page.getByRole("link", { name: "Last 12 months" }).click();
  await expect(page).toHaveURL(/range=12m.*category=/);
  await expect(tableRow(page, "Utilities")).toHaveCount(0);

  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/reflect\/spending\?range=12m$/);
  await expect(tableRow(page, "Utilities")).toBeVisible();
});

test("a custom range with no spending says so", async ({ page }) => {
  await page.goto("/reflect/spending?from=2001-01&to=2001-03");
  await expect(page.getByText("No spending in this range.")).toBeVisible();
  await expect(page.getByText("Jan 2001 – Mar 2001")).toBeVisible();
});

test("/reflect opens the Spending report with its filters", async ({ page }) => {
  await page.goto("/reflect?range=ytd");
  await expect(page).toHaveURL(/\/reflect\/spending\?range=ytd$/);
  await expect(page.getByRole("link", { name: "Year to date" })).toHaveAttribute("aria-current", "true");
});
