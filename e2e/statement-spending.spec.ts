import { test, expect } from "@playwright/test";

/**
 * The Statement Tool's spending step (#343, plan #336): a made-up bank
 * statement, its card skipped, the card's own statement added, and the
 * spending sorted by hand (AI sorting is off in e2e, so every payee starts
 * as Other). Nothing is written: the cards step is skipped.
 */

// Made up: no real statement goes in this public repo.
const BANK = [
  "Date,Description,Memo,Amount",
  "2026-06-02,ISRACARD,card 4321,-1500.00",
  "2026-07-02,ISRACARD,card 4321,-1800.00",
  "2026-08-02,ISRACARD,card 4321,-1200.00",
  "2026-08-15,Salary,,12000.00",
].join("\n");
const CARD = [
  "Date,Merchant,Amount",
  "2026-06-05,Shufersal,300.00",
  "2026-07-05,Shufersal,450.00",
  "2026-08-05,Shufersal,150.00",
  "2026-07-09,Netflix,50.00",
].join("\n");

test("sorts a card statement's spending into groups", async ({ page }) => {
  await page.goto("/statements");
  await page.getByLabel("Bank statement file").setInputFiles({ name: "bank.csv", mimeType: "text/csv", buffer: Buffer.from(BANK) });
  await page.getByRole("button", { name: "Find my cards" }).click();
  await expect(page.getByTestId("statement-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Skip cards" }).click();

  await expect(page.getByTestId("card-file")).toHaveCount(1);
  await page.getByRole("button", { name: "Add its statement" }).click();
  await page.getByLabel("Statement file for Isracard - 4321").setInputFiles({
    name: "card.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CARD),
  });
  await page.getByRole("button", { name: "Read this statement" }).click();
  await expect(page.getByText("4 transactions read from card.csv")).toBeVisible();
  await page.getByRole("button", { name: "Sort my spending" }).click();

  await expect(page.getByText("Pick a group for each payee below.")).toBeVisible();
  await expect(page.getByTestId("spending-payee")).toHaveCount(2);
  await page.getByLabel("Group for Shufersal").selectOption("groceries");
  const groups = page.getByTestId("spending-groups");
  await expect(groups).toContainText(/Groceries.*300\.00 a month/);
  await expect(groups).toContainText(/Other.*16\.67 a month/);
});
