import { test, expect } from "@playwright/test";

/**
 * Reflect: Age of Money (#246). Read-only against the seed, which may not
 * have ten cash outflows yet, and earlier specs add their own, so this
 * checks the page's shape rather than a figure.
 */

test("the Age of Money tab keeps the range and hides the account and category filters", async ({ page }) => {
  await page.goto("/reflect/spending?range=3m");
  await page.getByRole("link", { name: "Age of Money" }).click();
  await expect(page).toHaveURL(/\/reflect\/age-of-money\?range=3m$/);
  await expect(page.getByRole("link", { name: "Age of Money" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Last 3 months" })).toHaveAttribute("aria-current", "true");
  // The sidebar has its own "All accounts" link, so look only in the filter bar.
  const filters = page.getByRole("form", { name: "Report filters" });
  await expect(filters).toBeVisible();
  await expect(filters.getByText("All accounts")).toHaveCount(0);
  await expect(filters.getByText("All categories")).toHaveCount(0);
});

test("a range before any spending says Age of Money needs more outflows", async ({ page }) => {
  await page.goto("/reflect/age-of-money?from=2001-01&to=2001-03");
  await expect(page.getByText("Age of Money needs at least 10 cash outflows. There are 0 so far.")).toBeVisible();
});
