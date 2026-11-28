import { test, expect, type Page } from "@playwright/test";

/**
 * Hard-delete a category (ADR 0012, #241): with no transactions, assigned
 * money returns to Ready to Assign; with transactions, a replacement is
 * required. Uses unique category names on the seeded budget so other
 * specs keep their fixtures.
 */

function utcMonthKey() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function rowContaining(page: Page, name: string) {
  return page
    .locator("main")
    .getByText(name, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'grid-cols-2')][1]");
}

async function addCategory(page: Page, groupLabel: string, name: string) {
  // The Everyday Expenses group's Add is the second exact "Add" after the
  // table-header Add category group — find the group header instead.
  const groupHeader = page
    .locator("main")
    .getByText(groupLabel, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'bg-neutral-100')][1]");
  await groupHeader.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(rowContaining(page, name)).toBeVisible();
}

async function openDeleteDialog(page: Page, name: string) {
  const row = rowContaining(page, name);
  await row.getByTitle("Rename or hide category").click();
  await row.getByTitle("Delete category").click();
  const dialog = page.getByRole("dialog", { name: new RegExp(`Delete ${name}`) });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("delete category", () => {
  test("assignments with no transactions return to Ready to Assign", async ({ page }) => {
    const name = "E2E Delete RTA Return";
    await page.goto(`/budget?month=${utcMonthKey()}`);
    await addCategory(page, "Immediate Obligations", name);

    const row = rowContaining(page, name);
    await row.locator('input[type="number"]').fill("40");
    await row.getByTitle("Save").click();
    await expect(row.getByTitle("Move money")).toContainText("40.00");

    const dialog = await openDeleteDialog(page, name);
    await expect(dialog).toContainText("Ready to Assign");
    await expect(dialog.getByLabel("Replacement category")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Delete category" }).click();

    await expect(page.locator("main").getByText(name, { exact: true })).toHaveCount(0);
  });

  test("transactions require a replacement category", async ({ page }) => {
    const name = "E2E Delete Merge Source";
    await page.goto(`/budget?month=${utcMonthKey()}`);
    await addCategory(page, "Immediate Obligations", name);

    await page.getByRole("link", { name: "Checking" }).click();
    await expect(page.getByRole("heading", { name: "Checking" })).toBeVisible();
    await page.getByRole("button", { name: "Add Transaction" }).click();
    const form = page
      .getByRole("button", { name: "Save and add another" })
      .locator("xpath=ancestor::div[contains(@class,'bg-brand-700/5')][1]");
    await form.getByPlaceholder("Payee").fill("E2E Delete Cafe");
    await form.locator("select").selectOption({ label: name });
    await form.locator('input[placeholder="0.00"][class*="text-danger"]').fill("12.00");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator('input[value="E2E Delete Cafe"]')).toBeVisible();

    await page.goto(`/budget?month=${utcMonthKey()}`);
    const dialog = await openDeleteDialog(page, name);
    await expect(dialog).toContainText("Move 1 transaction");
    const confirm = dialog.getByRole("button", { name: "Delete category" });
    await expect(confirm).toBeDisabled();

    const select = dialog.getByLabel("Replacement category");
    await select.selectOption({ label: "Groceries" });
    await confirm.click();

    await expect(page.locator("main").getByText(name, { exact: true })).toHaveCount(0);
    await expect(page.locator("main").getByText("Groceries", { exact: true })).toBeVisible();
  });
});
