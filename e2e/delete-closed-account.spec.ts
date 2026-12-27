import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * #335 / ADR 0027: closing an account keeps its transactions, so its money
 * still counts in Ready to Assign; deleting the closed account removes it
 * and all its transactions, and Ready to Assign drops back. Specs share one
 * database, so Ready to Assign is checked as a difference.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const ACCOUNT_NAME = "E2E Delete Closed Savings";

/** "$1,234.56" / "-$40.00" / "−$40.00" → cents. */
function cents(text: string): number {
  const negative = /^[-−]/.test(text.trim());
  const value = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
  return negative ? -value : value;
}

async function readyToAssignCents(page: Page): Promise<number> {
  await page.goto("/budget");
  await page.waitForLoadState("networkidle");
  const pill = page.getByRole("button", {
    name: /Ready to Assign|All Money Assigned|You assigned more than you have/,
  });
  return cents((await pill.locator("bdi").first().textContent()) ?? "");
}

async function openEditPopover(page: Page) {
  await page.getByRole("button", { name: `Edit ${ACCOUNT_NAME}` }).click();
  return page.getByRole("dialog", { name: "Edit account" });
}

test.describe("deleting a closed account", () => {
  test.afterAll(async () => {
    await prisma.account.deleteMany({ where: { name: ACCOUNT_NAME } });
    await prisma.$disconnect();
  });

  test("closing keeps its money in Ready to Assign; deleting removes it and its transactions", async ({
    page,
  }) => {
    await prisma.account.deleteMany({ where: { name: ACCOUNT_NAME } });
    const before = await readyToAssignCents(page);

    await page.getByRole("button", { name: "Add account" }).click();
    const form = page.locator("form").filter({ has: page.locator("#new-account-name") });
    await form.getByLabel("Name", { exact: true }).fill(ACCOUNT_NAME);
    await form.getByLabel("Starting balance").fill("777.77");
    await form.getByRole("button", { name: "Add account" }).click();
    await expect(page).toHaveURL(/\/accounts\/[^/]+$/);
    const account = await prisma.account.findFirstOrThrow({ where: { name: ACCOUNT_NAME } });

    expect(await readyToAssignCents(page)).toBe(before + 77_777);

    await (await openEditPopover(page)).getByRole("button", { name: "Close account" }).click();
    await expect(page.getByRole("dialog", { name: "Edit account" })).toBeHidden();
    expect(await readyToAssignCents(page)).toBe(before + 77_777);

    const popover = await openEditPopover(page);
    await popover.getByRole("button", { name: "Delete account" }).click();
    const confirm = popover.getByRole("button", { name: "Delete account" });
    await expect(confirm).toBeDisabled();
    await popover.getByLabel(`Type "${ACCOUNT_NAME}" to confirm deleting the account`).fill(ACCOUNT_NAME);
    await confirm.click();
    await expect(page.getByRole("button", { name: `Edit ${ACCOUNT_NAME}` })).toHaveCount(0);

    expect(await prisma.account.findUnique({ where: { id: account.id } })).toBeNull();
    expect(await prisma.transaction.count({ where: { accountId: account.id } })).toBe(0);
    expect(await readyToAssignCents(page)).toBe(before);
  });
});
