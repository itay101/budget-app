import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * The statement tool's first slice (#342, plan #336): upload a made-up
 * bank statement, confirm the card it paid, and open it. Column detection
 * is off in e2e, so the mapping step opens with the header guesses. The
 * card this spec opens is removed afterwards, with its Payment Category
 * group if that was the last card.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const CARD = "Isracard - 1234";

// Made up: no real statement goes in this public repo.
const STATEMENT = [
  "Date,Description,Memo,Amount",
  "2026-06-02,ISRACARD,card 1234,-1500.00",
  "2026-06-15,Salary,,12000.00",
  "2026-07-02,ISRACARD,card 1234,-1800.00",
  "2026-08-02,ISRACARD,card 1234,-1200.00",
  "2026-08-20,Grocer,,-400.00",
].join("\n");

test.afterAll(async () => {
  const card = await prisma.account.findFirst({ where: { name: CARD } });
  if (card) {
    await prisma.transaction.deleteMany({ where: { accountId: card.id } });
    await prisma.account.delete({ where: { id: card.id } });
  }
  await prisma.categoryGroup.deleteMany({
    where: { systemKind: "CREDIT_CARD_PAYMENTS", categories: { none: {} } },
  });
  await prisma.$disconnect();
});

test("finds the card a bank statement paid and opens it", async ({ page }) => {
  await page.goto("/budget");
  await page.getByRole("button", { name: /My Budget/ }).first().click();
  await page.getByRole("link", { name: "Suggest from statements" }).click();
  await expect(page.getByRole("heading", { name: "Suggest from statements" })).toBeVisible();

  await page.getByLabel("Bank statement file").setInputFiles({
    name: "statement.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(STATEMENT),
  });
  await page.getByRole("button", { name: "Find my cards" }).click();

  await expect(page.getByText("Read 5 transactions from Jun 2026 to Aug 2026.")).toBeVisible();
  const card = page.getByTestId("statement-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByLabel("Card name")).toHaveValue(CARD);
  await expect(card.getByText(/3 charges, about .*1,500\.00 a month/)).toBeVisible();

  await card.getByLabel("Owed today").fill("900");
  await page.getByRole("button", { name: "Open 1 card" }).click();
  await expect(page.getByText("1 card is open.")).toBeVisible();
  await page.getByRole("link", { name: CARD }).first().click();
  await expect(page.getByRole("heading", { name: CARD })).toBeVisible();

  const opened = await prisma.account.findFirstOrThrow({ where: { name: CARD } });
  expect(opened.type).toBe("CREDIT_CARD");
  expect(opened.balance).toBe(-900_000);
});
