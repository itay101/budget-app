import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Turning a saved transaction into a Transfer (ADR 0007) keeps the row: its
 * id, Cleared status, flag and import details survive, and both balances
 * come out right. The refresh after that save also reaches a row with an
 * edit in progress, without losing the edit. The spec uses its own
 * off-budget accounts, which are removed afterwards.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const FROM_NAME = "E2E Convert From";
const TO_NAME = "E2E Convert To";
const PAYEE_NAME = "E2E Mine";
const names = { name: { in: [FROM_NAME, TO_NAME] } };

let fromId: string;
let toId: string;
let convertedId: string;
let otherId: string;

test.beforeAll(async () => {
  await prisma.account.deleteMany({ where: names });
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  const account = { budgetId: budget.id, type: "OTHER" as const, onBudget: false };
  const from = await prisma.account.create({ data: { ...account, name: FROM_NAME, balance: -50_000 } });
  const to = await prisma.account.create({ data: { ...account, name: TO_NAME } });
  fromId = from.id;
  toId = to.id;

  // Newest first in the list: the converted row, then the other one.
  const converted = await prisma.transaction.create({
    data: {
      accountId: fromId,
      date: new Date("2026-11-20T00:00:00Z"),
      amount: -20_000,
      memo: "E2E convert",
      cleared: "CLEARED",
      flag: "RED",
      importedDate: new Date("2026-11-19T00:00:00Z"),
      importedPayeeName: "BANK MOVE",
      importedAmount: -20_000,
    },
  });
  const other = await prisma.transaction.create({
    data: { accountId: fromId, date: new Date("2026-11-10T00:00:00Z"), amount: -30_000, memo: "E2E other" },
  });
  convertedId = converted.id;
  otherId = other.id;
});

test.afterAll(async () => {
  await prisma.account.deleteMany({ where: names });
  await prisma.payee.deleteMany({ where: { name: PAYEE_NAME } });
  await prisma.$disconnect();
});

const inputs = (page: Page, placeholder: string) =>
  page.locator(`input[placeholder="${placeholder}"]`).filter({ visible: true });

const balanceOf = async (id: string) => (await prisma.account.findUniqueOrThrow({ where: { id } })).balance;

test("turning a transaction into a transfer keeps the row, and refreshes the others", async ({ page }) => {
  await page.goto(`/accounts/${fromId}`);
  await page.waitForLoadState("networkidle");
  await expect(inputs(page, "Memo")).toHaveCount(2);

  // An edit in progress on the second row, whose memo then changes elsewhere.
  await inputs(page, "Payee").nth(1).fill(PAYEE_NAME);
  await prisma.transaction.update({ where: { id: otherId }, data: { memo: "E2E changed elsewhere" } });

  await inputs(page, "Payee").nth(0).fill(`Transfer: ${TO_NAME}`);
  await page.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).first().click();

  await expect(inputs(page, "Memo").nth(1)).toHaveValue("E2E changed elsewhere");
  await expect(inputs(page, "Payee").nth(1)).toHaveValue(PAYEE_NAME);
  await expect(inputs(page, "Payee").nth(0)).toHaveValue(`Transfer: ${TO_NAME}`);

  const row = await prisma.transaction.findUniqueOrThrow({ where: { id: convertedId } });
  expect(row).toMatchObject({
    amount: -20_000,
    memo: "E2E convert",
    cleared: "CLEARED",
    flag: "RED",
    importedDate: new Date("2026-11-19T00:00:00Z"),
    importedPayeeName: "BANK MOVE",
    importedAmount: -20_000,
  });
  const twin = await prisma.transaction.findFirstOrThrow({ where: { accountId: toId } });
  expect(row.transferTransactionId).toBe(twin.id);
  expect(twin).toMatchObject({ amount: 20_000, memo: "E2E convert", transferTransactionId: convertedId });
  expect(await balanceOf(fromId)).toBe(-50_000);
  expect(await balanceOf(toId)).toBe(20_000);

  // Saving the edit keeps the memo that changed elsewhere.
  const save = page.getByRole("button", { name: "Save", exact: true }).filter({ visible: true });
  await expect(save).toHaveCount(1);
  await save.click();
  await expect(save).toHaveCount(0);
  expect(
    await prisma.transaction.findUniqueOrThrow({
      where: { id: otherId },
      select: { memo: true, amount: true, payee: { select: { name: true } } },
    }),
  ).toEqual({ memo: "E2E changed elsewhere", amount: -30_000, payee: { name: PAYEE_NAME } });
});
