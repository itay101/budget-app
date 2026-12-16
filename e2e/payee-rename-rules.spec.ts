import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";
import { E2E_TEST_USER_ID } from "../src/lib/e2eTestAuth";

/**
 * Payee Rename Rules (#276, ADR 0021) on the Payees page: add, edit and
 * remove a payee's rules, refuse a rule another payee already has, and
 * take a payee's rules with it when it's deleted. Which payee a File
 * Import then picks is covered by the unit tests of importedPayeeResolver.
 * The spec uses its own off-budget account and payees, and removes them
 * afterwards so later specs start clean.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

const PREFIX = "E2E Rule";
const GROCER = `${PREFIX} Grocer`;
const PIZZA = `${PREFIX} Pizza`;

let budgetId: string;
let accountId: string;
let grocerId: string;
let pizzaId: string;

test.beforeAll(async () => {
  const budget = await prisma.budget.findFirstOrThrow({
    where: { name: "My Budget", ownerId: E2E_TEST_USER_ID, deleted: false },
    orderBy: { createdAt: "asc" },
  });
  budgetId = budget.id;
  const account = await prisma.account.create({
    data: { budgetId, name: "E2E Rename Rules", type: "OTHER", onBudget: false, balance: -20_000 },
  });
  accountId = account.id;
  [grocerId, pizzaId] = await Promise.all(
    [GROCER, PIZZA].map(async (name) => (await prisma.payee.create({ data: { budgetId, name } })).id),
  );
  await prisma.transaction.create({
    data: { accountId, payeeId: grocerId, date: new Date(Date.UTC(2026, 10, 20)), amount: -20_000 },
  });
});

test.afterAll(async () => {
  await prisma.transaction.deleteMany({ where: { accountId } });
  await prisma.account.delete({ where: { id: accountId } }).catch(() => {});
  // A payee's rules go with it (onDelete: Cascade).
  await prisma.payee.deleteMany({ where: { budgetId, name: { startsWith: PREFIX } } });
  await prisma.$disconnect();
});

function row(page: Page, name: string) {
  return page.getByRole("listitem").filter({ hasText: name });
}

function panel(page: Page, name: string) {
  return page.getByRole("region", { name: `Import rules for ${name}` });
}

function rulesOf(payeeId: string) {
  return prisma.payeeRenameRule.findMany({ where: { payeeId }, select: { kind: true, text: true } });
}

test("add, edit, refuse a copy, remove, and delete a payee with its rules", async ({ page }) => {
  await page.goto(`/accounts/${accountId}`);
  await page.getByRole("link", { name: "Manage payees" }).click();
  await expect(page).toHaveURL(/\/payees$/);
  await page.getByRole("searchbox", { name: "Search payees" }).fill(PREFIX);

  // Add a rule to the grocer.
  await row(page, GROCER).getByRole("button", { name: "Import rules" }).click();
  const grocer = panel(page, GROCER);
  await expect(grocer).toContainText("No rules yet.");
  await grocer.getByLabel("Text to match").fill("GRCR");
  await grocer.getByRole("button", { name: "Add rule" }).click();
  await expect.poll(() => rulesOf(grocerId)).toEqual([{ kind: "CONTAINS", text: "GRCR" }]);
  await expect(grocer.getByRole("list", { name: "Import rules" })).toContainText("Contains “GRCR”");
  await expect(row(page, GROCER)).toContainText("1 import rule");

  // Edit it in place.
  await grocer.getByRole("button", { name: "Edit rule" }).click();
  const list = grocer.getByRole("list", { name: "Import rules" });
  await list.getByLabel("Imported name").selectOption("STARTS_WITH");
  await list.getByLabel("Text to match").fill("GRCR 1");
  await list.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => rulesOf(grocerId)).toEqual([{ kind: "STARTS_WITH", text: "GRCR 1" }]);
  await grocer.getByRole("button", { name: "Done" }).click();

  // The same rule on another payee is refused, naming the payee that has it.
  await row(page, PIZZA).getByRole("button", { name: "Import rules" }).click();
  const pizza = panel(page, PIZZA);
  await pizza.getByLabel("Imported name").selectOption("STARTS_WITH");
  await pizza.getByLabel("Text to match").fill("grcr  1");
  await pizza.getByRole("button", { name: "Add rule" }).click();
  await expect(pizza).toContainText(`${GROCER} already has a rule like this one`);
  expect(await rulesOf(pizzaId)).toEqual([]);

  // A different rule is fine.
  await pizza.getByLabel("Imported name").selectOption("CONTAINS");
  await pizza.getByLabel("Text to match").fill("PZ");
  await pizza.getByRole("button", { name: "Add rule" }).click();
  await expect.poll(() => rulesOf(pizzaId)).toEqual([{ kind: "CONTAINS", text: "PZ" }]);
  await pizza.getByRole("button", { name: "Done" }).click();

  // Remove the grocer's rule.
  await row(page, GROCER).getByRole("button", { name: "Import rules" }).click();
  await panel(page, GROCER).getByRole("button", { name: "Remove rule" }).click();
  await expect.poll(() => rulesOf(grocerId)).toEqual([]);
  await expect(panel(page, GROCER)).toContainText("No rules yet.");

  // Deleting an unused payee says its rules go too, and takes them.
  await row(page, PIZZA).getByRole("button", { name: "Delete", exact: true }).click();
  await row(page, PIZZA).getByRole("button", { name: `Delete ${PIZZA} and its rule` }).click();
  await expect.poll(async () => prisma.payee.findUnique({ where: { id: pizzaId } })).toBeNull();
  expect(await prisma.payeeRenameRule.count({ where: { budgetId, text: "PZ" } })).toBe(0);
});
