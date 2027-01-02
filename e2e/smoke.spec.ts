import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * Read-only sanity checks that the app boots and its main pages render
 * against the seeded database (see prisma/seed.ts) - "Checking"/"Credit
 * Card" accounts, an "Immediate Obligations" category group, and one
 * "Weekly shop" transaction. These never write anything, so they're safe
 * to run in any order and alongside the mutating specs.
 *
 * Account/transaction fields (name/payee/memo/amount) render as
 * always-editable inputs, not plain text (see AccountsTable.tsx and
 * TransactionRow in TransactionsTable.tsx). Playwright has no
 * getByDisplayValue (that's a Testing Library method), so their values
 * are asserted via this `valueField` helper instead of getByText - a
 * plain CSS attribute selector works here because these are freshly
 * server-rendered values, not ones changed client-side after load.
 */
function valueField(scope: Page | Locator, value: string) {
  return scope.locator(`input[value="${value}"]`);
}

test("home redirects to the budget page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/budget$/);
  await expect(
    page.getByRole("heading", { name: "Budget", level: 1 }),
  ).toBeVisible();
});

test("budget page lists the seeded category group and category", async ({
  page,
}) => {
  await page.goto("/budget");
  await expect(page.getByText("Immediate Obligations")).toBeVisible();
  await expect(page.getByText("Groceries", { exact: true })).toBeVisible();
  // Budgeted $500.00, activity -$84.99 (the seeded "Weekly shop" purchase).
  await expect(page.getByText("-$84.99")).toBeVisible();
});

test("the Accounts address opens All Accounts, and each account has an edit pencil", async ({
  page,
}) => {
  // All Accounts replaced the Accounts page (ADR 0055).
  await page.goto("/accounts");
  await expect(page).toHaveURL(/\/accounts\/all$/);
  await expect(
    page.locator("main").getByRole("heading", { name: "All Accounts", level: 1 }),
  ).toBeVisible();
  // Each account is edited from its pencil in the sidebar now.
  await expect(page.getByRole("button", { name: "Edit Checking" })).toBeAttached();
  await expect(page.getByRole("button", { name: "Edit Credit Card" })).toBeAttached();
});

test("sidebar navigates to an account's transaction list", async ({
  page,
}) => {
  await page.goto("/budget");
  // Next.js's client-side <Link> navigation needs hydration to intercept
  // the click; without this, an immediate click can race it.
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Checking" }).click();
  await expect(page).toHaveURL(/\/accounts\/[^/]+$/);
  await expect(valueField(page, "Weekly shop")).toBeVisible();
  await expect(valueField(page, "Starting balance")).toBeVisible();
});

test("all accounts page aggregates transactions across accounts", async ({
  page,
}) => {
  await page.goto("/accounts/all");
  await expect(
    page.getByRole("heading", { name: "All Accounts", level: 1 }),
  ).toBeVisible();
  // Starting-balance transactions are deliberately excluded here (see
  // src/app/accounts/all/page.tsx), so only the grocery purchase shows.
  await expect(valueField(page, "Weekly shop")).toBeVisible();
  await expect(valueField(page, "Starting balance")).toHaveCount(0);
});
