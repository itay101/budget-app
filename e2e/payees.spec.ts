import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Manage Payees (#274, ADR 0020): reach the Payees page from the register,
 * rename a payee onto another's name and Combine them, hide a payee and
 * delete an unused one. The spec uses its own off-budget account and
 * payees, and removes them afterwards so later specs start clean.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

const PREFIX = "E2E Payee";
const KEEP = `${PREFIX} Grocer`;
const DUPLICATE = `${PREFIX} GRCR 123`;
const UNUSED = `${PREFIX} Typo`;

let budgetId: string;
let accountId: string;
let keepId: string;
let duplicateId: string;
let unusedId: string;

test.beforeAll(async () => {
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  budgetId = budget.id;
  const account = await prisma.account.create({
    data: { budgetId, name: "E2E Payees", type: "OTHER", onBudget: false, balance: -60_000 },
  });
  accountId = account.id;
  [keepId, duplicateId, unusedId] = await Promise.all(
    [KEEP, DUPLICATE, UNUSED].map(async (name) => (await prisma.payee.create({ data: { budgetId, name } })).id),
  );
  await prisma.transaction.createMany({
    data: [keepId, keepId, duplicateId].map((payeeId, i) => ({
      accountId,
      payeeId,
      date: new Date(Date.UTC(2026, 10, 20 - i)),
      amount: -20_000,
    })),
  });
});

test.afterAll(async () => {
  await prisma.transaction.deleteMany({ where: { accountId } });
  await prisma.account.delete({ where: { id: accountId } }).catch(() => {});
  await prisma.payee.deleteMany({ where: { budgetId, name: { startsWith: PREFIX } } });
  await prisma.$disconnect();
});

function row(page: Page, name: string) {
  return page.getByRole("listitem").filter({ hasText: name });
}

test("rename onto another payee's name combines them, then hide and delete", async ({ page }) => {
  await page.goto(`/accounts/${accountId}`);
  await page.getByRole("link", { name: "Manage payees" }).click();
  await expect(page).toHaveURL(/\/payees$/);
  await page.getByRole("searchbox", { name: "Search payees" }).fill(PREFIX);

  await expect(row(page, KEEP)).toContainText("2 transactions");
  await expect(row(page, DUPLICATE)).toContainText("1 transaction");

  // Renaming the bank's spelling onto the kept name offers Combine.
  await row(page, DUPLICATE).getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Payee name").fill(KEEP.toLowerCase());
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: `${KEEP} already exists` }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Combine them" }).click();

  await expect
    .poll(async () => prisma.transaction.count({ where: { accountId, payeeId: keepId } }))
    .toBe(3);
  expect(await prisma.payee.findUnique({ where: { id: duplicateId } })).toBeNull();
  await expect(row(page, KEEP)).toContainText("3 transactions");
  await expect(row(page, DUPLICATE)).toHaveCount(0);

  // Hiding moves the payee to the Hidden list.
  await row(page, KEEP).getByRole("button", { name: "Hide" }).click();
  await expect
    .poll(async () => (await prisma.payee.findUniqueOrThrow({ where: { id: keepId } })).hidden)
    .toBe(true);
  await expect(page.getByText("Hidden (1)")).toBeVisible();

  // Only an unused payee can be deleted.
  await row(page, UNUSED).getByRole("button", { name: "Delete", exact: true }).click();
  await row(page, UNUSED).getByRole("button", { name: `Delete ${UNUSED}` }).click();
  await expect.poll(async () => prisma.payee.findUnique({ where: { id: unusedId } })).toBeNull();
});
