import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * The Statement Tool keeps its analysis in the Budget (ADR 0032): sorted
 * spending survives a reload and can be picked up, and Start over removes
 * it. A made-up statement; AI sorting is off in e2e, so the payee is sorted
 * by hand. The saved analysis is removed afterwards.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

// Made up: no real statement goes in this public repo.
const BANK = [
  "Date,Description,Memo,Amount",
  "2026-06-03,Shufersal,,-300.00",
  "2026-07-03,Shufersal,,-450.00",
  "2026-08-03,Shufersal,,-150.00",
  "2026-08-15,Salary,,12000.00",
].join("\n");

test.afterAll(async () => {
  await prisma.statementAnalysis.deleteMany({});
  await prisma.$disconnect();
});

test("keeps the sorted spending to pick up after a reload, until Start over", async ({ page }) => {
  await page.goto("/statements");
  await page.getByLabel("Bank statement file").setInputFiles({ name: "bank.csv", mimeType: "text/csv", buffer: Buffer.from(BANK) });
  await page.getByRole("button", { name: "Find my cards" }).click();
  await page.getByRole("button", { name: "Skip cards" }).click();

  await page.getByLabel("Group for Shufersal").selectOption("groceries");
  await expect(page.getByText("Saved to this budget")).toBeVisible();
  await expect
    .poll(async () => JSON.stringify((await prisma.statementAnalysis.findFirst())?.data ?? null))
    .toContain('"groceries"');
  const saved = await prisma.statementAnalysis.findFirstOrThrow();
  expect(JSON.stringify(saved.data)).not.toContain("Salary");

  await page.reload();
  await expect(page.getByText(/You have an analysis saved on/)).toBeVisible();
  await page.getByRole("button", { name: "Pick it up" }).click();
  await expect(page.getByText("Picked up where you left off.")).toBeVisible();
  await expect(page.getByLabel("Group for Shufersal")).toHaveValue("groceries");
  await expect(page.getByTestId("spending-groups")).toContainText(/Groceries.*300\.00 a month/);

  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByLabel("Bank statement file")).toBeVisible();
  expect(await prisma.statementAnalysis.count()).toBe(0);
});
