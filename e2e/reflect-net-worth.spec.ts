import { test, expect, type Page } from "@playwright/test";

/**
 * Reflect: Net Worth (#246). Read-only against the seed: Checking (on
 * budget, above zero) and the off-budget Credit Card (below zero). Earlier
 * specs may add their own accounts and transactions, so rows are checked,
 * not fixed totals.
 */

function tableRow(page: Page, name: string | RegExp) {
  return page
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name, exact: typeof name === "string" }) });
}

test("the Net Worth tab keeps the range and hides the category filter", async ({ page }) => {
  await page.goto("/reflect/spending?range=3m");
  await page.getByRole("link", { name: "Net Worth" }).click();
  await expect(page).toHaveURL(/\/reflect\/net-worth\?range=3m$/);
  await expect(page.getByRole("link", { name: "Net Worth" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Last 3 months" })).toHaveAttribute("aria-current", "true");
  await expect(page.getByText("All categories")).toHaveCount(0);
});

test("the month table shows each account, tracking ones too, then the totals", async ({ page }) => {
  await page.goto("/reflect/net-worth?range=3m");
  await expect(page.getByRole("heading", { name: "Net worth by month" })).toBeVisible();
  await expect(tableRow(page, "Checking")).toBeVisible();
  await expect(tableRow(page, /^Credit Card\s*\(Tracking\)$/)).toBeVisible();
  await expect(tableRow(page, "Assets")).toBeVisible();
  await expect(tableRow(page, "Debts")).toBeVisible();
  await expect(tableRow(page, "Net worth")).toBeVisible();
});

test("a range before any money says so", async ({ page }) => {
  await page.goto("/reflect/net-worth?from=2001-01&to=2001-03");
  await expect(page.getByText("No account has a balance in this range.")).toBeVisible();
});
