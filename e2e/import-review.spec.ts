import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * The approve queue for imported transactions (#272 / ADR 0019): unmatch
 * an Import Match into two rows, approve one row, then "Approve all". The
 * rows are seeded as a File Import would leave them, in an off-budget
 * account of its own (no categories, so the budget page is untouched),
 * which is removed afterwards.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

let accountId: string;
let matchedId: string;
let groceryId: string;
const IMPORTED_ON = new Date(Date.UTC(2026, 10, 21));

test.beforeAll(async () => {
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  const account = await prisma.account.create({
    data: {
      budgetId: budget.id,
      name: "E2E Import Review",
      type: "OTHER",
      onBudget: false,
      balance: -14_500,
    },
  });
  accountId = account.id;

  // Entered by hand on the 20th, then matched by an import of the 21st.
  const matched = await prisma.transaction.create({
    data: {
      accountId,
      date: new Date(Date.UTC(2026, 10, 20)),
      amount: -4_500,
      memo: "E2E entered coffee",
      cleared: "CLEARED",
      approved: false,
      importedDate: IMPORTED_ON,
      importedPayeeName: "COFFEE SHOP 12",
      importedAmount: -4_500,
      matchedAt: new Date(),
    },
  });
  matchedId = matched.id;
  // A new row the import created.
  const grocery = await prisma.transaction.create({
    data: {
      accountId,
      date: IMPORTED_ON,
      amount: -10_000,
      memo: "E2E imported grocery",
      cleared: "CLEARED",
      approved: false,
      importedDate: IMPORTED_ON,
      importedPayeeName: "GROCER",
      importedAmount: -10_000,
    },
  });
  groceryId = grocery.id;
});

test.afterAll(async () => {
  await prisma.transaction.deleteMany({ where: { accountId } });
  await prisma.account.delete({ where: { id: accountId } }).catch(() => {});
  await prisma.$disconnect();
});

test("unmatch an Import Match, approve one row, then approve the rest", async ({ page }) => {
  await page.goto(`/accounts/${accountId}`);
  const strips = page.getByTestId("import-review");
  await expect(page.getByText("2 imported transactions wait for review")).toBeVisible();
  await expect(strips).toHaveCount(2);
  await expect(page.getByText("Matched with the import of COFFEE SHOP 12 on Nov 21, 2026")).toBeVisible();

  // Unmatch: the entered row goes back to how it was, and the file's row
  // comes in on its own, Cleared and Unapproved.
  await page.getByRole("button", { name: "Unmatch", exact: true }).click();
  await expect(page.getByText("Matched with the import of")).toBeHidden();
  await expect(strips).toHaveCount(2);
  await expect(page.getByText("2 imported transactions wait for review")).toBeVisible();

  const entered = await prisma.transaction.findUniqueOrThrow({ where: { id: matchedId } });
  expect(entered).toMatchObject({
    cleared: "UNCLEARED",
    approved: true,
    importedDate: null,
    matchedAt: null,
  });
  const recreated = await prisma.transaction.findFirstOrThrow({
    where: { accountId, id: { notIn: [matchedId, groceryId] } },
  });
  expect(recreated).toMatchObject({
    amount: -4_500,
    cleared: "CLEARED",
    approved: false,
    importedPayeeName: "COFFEE SHOP 12",
  });
  expect(recreated.date.toISOString().slice(0, 10)).toBe("2026-11-21");
  const afterUnmatch = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
  expect(afterUnmatch.balance).toBe(-19_000);

  // Approve one row from its strip.
  await page.getByRole("button", { name: "Approve this transaction" }).first().click();
  await expect(strips).toHaveCount(1);
  await expect(page.getByText("1 imported transaction waits for review")).toBeVisible();

  // Approve all clears the queue without moving the balance.
  await page.getByRole("button", { name: /Approve all \(1\)/ }).click();
  await expect(strips).toHaveCount(0);
  await expect(page.getByText(/wait(s)? for review/)).toBeHidden();

  const waiting = await prisma.transaction.count({ where: { accountId, approved: false } });
  expect(waiting).toBe(0);
  const afterApprove = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
  expect(afterApprove.balance).toBe(-19_000);
});
