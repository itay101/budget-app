import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * ADR 0029: "Make a Fresh Start" in the budget switcher makes a new budget
 * with the old one's setup and a zero Starting Balance per open account,
 * and keeps the old one as a dated archive that no longer holds the
 * currency. Uses its own SGD budget, so no other spec's budget changes.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const OLD_NAME = "E2E Fresh Start";
const NEW_NAME = "E2E Fresh Start 2027";

async function seedBudget() {
  const budget = await prisma.budget.create({
    data: { name: OLD_NAME, currency: "SGD", ownerId: E2E_TEST_USER_ID },
  });
  const inflow = await prisma.categoryGroup.create({
    data: { budgetId: budget.id, name: "Inflow", sortOrder: -1, systemKind: "INFLOW" },
  });
  const readyToAssign = await prisma.category.create({
    data: { categoryGroupId: inflow.id, name: "Inflow: Ready to Assign", systemKind: "READY_TO_ASSIGN" },
  });
  const bills = await prisma.categoryGroup.create({ data: { budgetId: budget.id, name: "Bills" } });
  const rent = await prisma.category.create({ data: { categoryGroupId: bills.id, name: "Rent" } });
  await prisma.categoryTarget.create({
    data: {
      categoryId: rent.id,
      startMonth: new Date("2026-01-01T00:00:00Z"),
      kind: "SET_ASIDE",
      cadence: "MONTHLY",
      amount: 1_500_000,
    },
  });
  const account = await prisma.account.create({
    data: { budgetId: budget.id, name: "E2E Fresh Checking", balance: 2_000_000 },
  });
  const landlord = await prisma.payee.create({ data: { budgetId: budget.id, name: "E2E Landlord" } });
  await prisma.transaction.create({
    data: {
      accountId: account.id,
      categoryId: readyToAssign.id,
      date: new Date("2026-11-02T00:00:00Z"),
      amount: 2_000_000,
      memo: "Old history",
    },
  });
  await prisma.categoryMonth.create({
    data: { categoryId: rent.id, month: new Date("2026-11-01T00:00:00Z"), budgeted: 1_500_000 },
  });
  await prisma.scheduledTransaction.create({
    data: {
      budgetId: budget.id,
      accountId: account.id,
      payeeId: landlord.id,
      categoryId: rent.id,
      amount: -1_500_000,
      frequency: "MONTHLY",
      anchorDate: new Date("2099-01-01T00:00:00Z"),
      nextDate: new Date("2099-01-01T00:00:00Z"),
      createdById: E2E_TEST_USER_ID,
    },
  });
  return budget;
}

async function cleanUp() {
  await prisma.budget.deleteMany({
    where: { ownerId: E2E_TEST_USER_ID, name: { startsWith: OLD_NAME } },
  });
}

test.describe("Fresh Start", () => {
  test.beforeAll(cleanUp);
  test.afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  test("keeps the setup, starts accounts at zero, and archives the old budget", async ({
    page,
    baseURL,
  }, testInfo) => {
    // Kept in the report as review pictures of the flow.
    const snap = async (name: string) =>
      testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
    const old = await seedBudget();
    await page.context().addCookies([{ name: "budgetId", value: old.id, url: baseURL! }]);

    await page.goto("/budget");
    await page.getByRole("button", { name: new RegExp(`^${OLD_NAME} \\(`) }).click();
    await page.getByRole("button", { name: "Make a Fresh Start" }).click();

    const dialog = page.getByRole("dialog", { name: "Make a Fresh Start" });
    await expect(dialog.getByLabel("Name of the new budget")).toHaveValue(OLD_NAME);
    await snap("1-fresh-start-dialog");
    await dialog.getByLabel("Name of the new budget").fill(NEW_NAME);
    await dialog.getByRole("button", { name: "Make a Fresh Start" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: new RegExp(`^${NEW_NAME} \\(`) })).toBeVisible();
    await snap("2-new-budget");

    const archived = await prisma.budget.findUniqueOrThrow({ where: { id: old.id } });
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.name).toMatch(new RegExp(`^${OLD_NAME} \\(Archived \\d{4}-\\d{2}-\\d{2}\\)$`));
    expect(await prisma.transaction.count({ where: { account: { budgetId: old.id } } })).toBe(1);
    expect(await prisma.scheduledTransaction.count({ where: { budgetId: old.id } })).toBe(0);

    const fresh = await prisma.budget.findFirstOrThrow({
      where: { ownerId: E2E_TEST_USER_ID, name: NEW_NAME, archivedAt: null, deleted: false },
      include: {
        accounts: { include: { transactions: true } },
        categoryGroups: { include: { categories: { include: { targets: true, months: true } } } },
        scheduledTransactions: true,
      },
    });
    expect(fresh.currency).toBe("SGD");
    expect(fresh.accounts.map((a) => [a.name, a.balance])).toEqual([["E2E Fresh Checking", 0]]);
    expect(fresh.accounts[0].transactions.map((t) => [t.amount, t.memo])).toEqual([[0, "Starting balance"]]);
    const rent = fresh.categoryGroups.flatMap((g) => g.categories).find((c) => c.name === "Rent")!;
    expect(rent.targets.map((t) => [t.kind, t.amount])).toEqual([["SET_ASIDE", 1_500_000]]);
    expect(rent.months).toEqual([]);
    expect(fresh.scheduledTransactions.map((s) => [s.accountId, s.categoryId])).toEqual([
      [fresh.accounts[0].id, rent.id],
    ]);

    // The archive stays in the switcher, tagged, and has no Fresh Start of its own.
    await page.getByRole("button", { name: new RegExp(`^${NEW_NAME} \\(`) }).click();
    await snap("3-switcher-with-archive");
    await page.getByRole("button", { name: archived.name, exact: true }).click();
    await expect(page.getByRole("button", { name: new RegExp(`^${OLD_NAME} \\(Archived`) })).toBeVisible();
    await page.getByRole("button", { name: new RegExp(`^${OLD_NAME} \\(Archived`) }).click();
    await expect(page.getByRole("button", { name: "Make a Fresh Start" })).toHaveCount(0);
    await snap("4-archive-menu-without-fresh-start");
  });
});
