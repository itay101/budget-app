import { test, expect, type Page } from "@playwright/test";

/**
 * Reflect: Income vs Expense (#246). Read-only against the seed, whose only
 * income is the Checking account's Starting Balance (left out of income)
 * and whose spending is Immediate Obligations. Earlier specs may add their
 * own transactions, so rows are checked, not fixed totals.
 */

function tableRow(page: Page, name: string) {
  return page
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name, exact: true }) });
}

test("the Income vs Expense tab keeps the Spending filters", async ({ page }) => {
  await page.goto("/reflect/spending?range=3m");
  await page.getByRole("link", { name: "Income vs Expense" }).click();
  await expect(page).toHaveURL(/\/reflect\/income-expense\?range=3m$/);
  await expect(page.getByRole("link", { name: "Income vs Expense" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Last 3 months" })).toHaveAttribute("aria-current", "true");
});

test("the month table shows income, expenses by group, and net", async ({ page }) => {
  await page.goto("/reflect/income-expense?range=3m");
  await expect(page.getByRole("heading", { name: "Income and expenses by month" })).toBeVisible();
  await expect(tableRow(page, "Income")).toBeVisible();
  await expect(tableRow(page, "Expenses")).toBeVisible();
  await expect(tableRow(page, "Immediate Obligations")).toBeVisible();
  await expect(tableRow(page, "Net")).toBeVisible();
  // A Starting Balance is the account's opening money, not income.
  await expect(tableRow(page, "Starting Balance")).toHaveCount(0);
});

test("picking a category says it narrows expenses only", async ({ page }) => {
  await page.goto("/reflect/income-expense?range=3m");
  await page.getByText("All categories").click();
  await page.getByRole("group", { name: "Immediate Obligations" }).getByLabel("Groceries").check();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/\/reflect\/income-expense\?.*category=/);
  await expect(page.getByText("The category filter narrows expenses only; income shows in full.")).toBeVisible();
});

test("a custom range with nothing in it says so", async ({ page }) => {
  await page.goto("/reflect/income-expense?from=2001-01&to=2001-03");
  await expect(page.getByText("No income or spending in this range.")).toBeVisible();
});
