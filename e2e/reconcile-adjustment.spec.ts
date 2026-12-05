import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";
import { RECONCILIATION_ADJUSTMENT_PAYEE } from "../src/lib/payees";

/**
 * Reconciling with a mismatched statement amount (#242): the user declines
 * the proposed balance, enters the statement amount, and confirms a
 * Reconciliation Balance Adjustment for the gap. The spec uses its own
 * on-budget account so the gap is known, and deletes it afterwards so the
 * adjustment's Ready to Assign inflow doesn't leak into later specs.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

let accountId: string;
let readyToAssignId: string;

test.beforeAll(async () => {
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  const readyToAssign = await prisma.category.findFirstOrThrow({
    where: { categoryGroup: { budgetId: budget.id }, systemKind: "READY_TO_ASSIGN" },
  });
  readyToAssignId = readyToAssign.id;
  const account = await prisma.account.create({
    data: {
      budgetId: budget.id,
      name: "E2E Reconcile Adjustment",
      type: "CHECKING",
      onBudget: true,
      balance: 100_000,
    },
  });
  accountId = account.id;
  await prisma.transaction.create({
    data: {
      accountId,
      categoryId: readyToAssignId,
      date: new Date(),
      amount: 100_000,
      memo: "E2E reconcile seed",
      cleared: "CLEARED",
    },
  });
});

test.afterAll(async () => {
  await prisma.transaction.deleteMany({ where: { accountId } });
  await prisma.account.delete({ where: { id: accountId } }).catch(() => {});
  await prisma.$disconnect();
});

test("a mismatched statement amount is squared up with a Ready to Assign balance adjustment", async ({
  page,
}) => {
  await page.goto(`/accounts/${accountId}`);

  // 1) "Is $100.00 correct?" → No. 2) Statement amount prompt → 125.50.
  // 3) "Add a Reconciliation Balance Adjustment of $25.50…?" → Yes.
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    if (dialog.type() === "prompt") return dialog.accept("125.50");
    return dialogs.length === 1 ? dialog.dismiss() : dialog.accept();
  });

  await page.getByRole("button", { name: "Reconcile", exact: true }).click();
  await expect(page.getByText(/Reconciling — gap of\s*\$25\.50/)).toBeVisible();

  await page.getByRole("button", { name: "Create adjustment & reconcile" }).click();
  await expect(page.getByRole("button", { name: "Create adjustment & reconcile" })).toBeHidden();
  expect(dialogs[2]).toContain("$25.50");

  // On desktop the payee is an editable input (the plain-text payee is the
  // md:hidden mobile card), so match its value like transactions.spec does.
  await expect(
    page
      .locator(`input[value="${RECONCILIATION_ADJUSTMENT_PAYEE}"]`)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();

  const adjustment = await prisma.transaction.findFirstOrThrow({
    where: { accountId, payee: { name: RECONCILIATION_ADJUSTMENT_PAYEE } },
  });
  expect(adjustment).toMatchObject({
    amount: 25_500,
    categoryId: readyToAssignId,
    cleared: "RECONCILED",
  });

  const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
  expect(account.balance).toBe(125_500);
  const unreconciled = await prisma.transaction.count({
    where: { accountId, cleared: { not: "RECONCILED" } },
  });
  expect(unreconciled).toBe(0);
});
