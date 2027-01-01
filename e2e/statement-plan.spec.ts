import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * The Statement Tool's goals, suggested plan and apply (#344, plan #336):
 * a made-up bank statement, its card skipped, spending left as it is (AI
 * sorting is off in e2e), one Other goal, and only that goal kept on the
 * review step. The category this spec adds is removed afterwards, with the
 * Goals group if the spec added it.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const GOAL = "E2E rainy day goal";
let goalsGroupExisted = false;

// Made up: no real statement goes in this public repo.
const BANK = [
  "Date,Description,Memo,Amount",
  "2026-06-02,ISRACARD,card 4321,-1500.00",
  "2026-07-02,ISRACARD,card 4321,-1800.00",
  "2026-08-02,ISRACARD,card 4321,-1200.00",
  "2026-08-15,Salary,,12000.00",
].join("\n");

test.beforeAll(async () => {
  goalsGroupExisted = (await prisma.categoryGroup.count({ where: { name: "Goals", systemKind: null } })) > 0;
});

test.afterAll(async () => {
  await prisma.category.deleteMany({ where: { name: GOAL } });
  if (!goalsGroupExisted) {
    await prisma.categoryGroup.deleteMany({ where: { name: "Goals", systemKind: null, categories: { none: {} } } });
  }
  await prisma.$disconnect();
});

test("suggests a plan with a goal and adds only what's kept", async ({ page }) => {
  await page.goto("/statements");
  await page.getByLabel("Bank statement file").setInputFiles({ name: "bank.csv", mimeType: "text/csv", buffer: Buffer.from(BANK) });
  await page.getByRole("button", { name: "Find my cards" }).click();
  await page.getByRole("button", { name: "Skip cards" }).click();
  await page.getByRole("button", { name: "Sort my spending" }).click();
  await page.getByRole("button", { name: "Set my goals" }).click();

  // $4,000 a month came in and $1,500 went out: the goals start with an emergency fund, removed here.
  await expect(page.getByTestId("statement-cash-flow")).toContainText(/about \D*2,500\.00 a month left over/);
  await expect(page.getByLabel("Amount: Emergency fund")).toHaveValue("4500");
  await page.getByRole("button", { name: "Remove: Emergency fund" }).click();
  await expect(page.getByText("No goals yet.")).toBeVisible();
  await page.getByRole("button", { name: "+ Other" }).click();
  await page.getByLabel("Goal name").fill(GOAL);
  await page.getByLabel("Amount: Other").fill("2500");
  await page.getByRole("button", { name: "Suggest my plan" }).click();

  const rows = page.getByTestId("plan-category");
  await expect(rows.filter({ hasText: GOAL })).toContainText("2,500.00 by");
  // Keep only the goal: untick every suggested spending category.
  for (const row of await rows.filter({ hasNotText: GOAL }).all()) {
    await row.getByRole("checkbox").uncheck();
  }
  await page.getByRole("button", { name: "Add 1 item to my budget" }).click();
  await expect(page.getByText("1 category was added and 1 target was set.")).toBeVisible();

  const added = await prisma.category.findFirstOrThrow({
    where: { name: GOAL },
    include: { categoryGroup: true, targets: true },
  });
  expect(added.categoryGroup.name).toBe("Goals");
  expect(added.targets).toHaveLength(1);
  expect(added.targets[0]).toMatchObject({ kind: "BALANCE", amount: 2_500_000 });
  expect(added.targets[0].dueDate).not.toBeNull();
});
