import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * Month summary in the Ready to Assign drawer (#227). Specs share one
 * database, so the identity Carried Over + Assigned + Activity = Available
 * is checked from the rendered lines rather than fixed seed amounts.
 */

function utcMonthKey(offset: number) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthName(offset: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "$1,234.56" / "-$40.00" / "−$40.00" / "=$10.00" → milliunits. */
function milliunits(text: string): number {
  const trimmed = text.trim().replace(/^=/, "");
  const negative = /^[-−]/.test(trimmed);
  const value = Math.round(Number(trimmed.replace(/[^0-9.]/g, "")) * 1000);
  return negative ? -value : value;
}

function pill(page: Page): Locator {
  return page.getByRole("button", { name: /Ready to Assign|All Money Assigned|You assigned more than you have/ });
}

async function openMonthSummary(page: Page, offset = 0) {
  await page.goto(`/budget?month=${utcMonthKey(offset)}`);
  await pill(page).click();
  const drawer = page.getByRole("dialog", { name: monthName(offset) });
  await expect(drawer).toBeVisible();

  // The summary control includes an icon ligature, so match with hasText
  // (not exact). Expand when phones start the section collapsed.
  const summaryToggle = drawer.locator("summary").filter({ hasText: "Month summary" });
  await expect(summaryToggle).toBeVisible();
  const details = drawer.locator("details").filter({ has: summaryToggle });
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await summaryToggle.click();
  }

  const summary = drawer.getByRole("region", { name: "Month summary" });
  await expect(summary).toBeVisible();
  return { drawer, summary };
}

function lineAmount(summary: Locator, label: RegExp | string) {
  return summary.locator("div").filter({ hasText: label }).locator("bdi").last();
}

test.describe("Month summary in the Ready to Assign drawer (#227)", () => {
  test("Carried Over + Assigned + Activity = Available for the current month", async ({ page }) => {
    const { summary } = await openMonthSummary(page, 0);

    await expect(summary.getByText(`Carried over from ${monthName(-1)}`)).toBeVisible();
    await expect(summary.getByText("Assigned", { exact: true })).toBeVisible();
    await expect(summary.getByText("Activity", { exact: true })).toBeVisible();
    await expect(summary.getByText("Available", { exact: true })).toBeVisible();
    await expect(summary.getByText("Underfunded", { exact: true })).toBeVisible();
    await expect(summary.getByText("Cost to Be Me", { exact: true })).toBeVisible();

    const carried = milliunits((await lineAmount(summary, /Carried over from/).textContent()) ?? "");
    const assigned = milliunits((await lineAmount(summary, /^Assigned/).textContent()) ?? "");
    const activity = milliunits((await lineAmount(summary, /^Activity/).textContent()) ?? "");
    const available = milliunits((await lineAmount(summary, /^Available/).textContent()) ?? "");
    expect(carried + assigned + activity).toBe(available);
  });

  test("a past month shows its own figures and the same identity", async ({ page }) => {
    const { summary } = await openMonthSummary(page, -1);

    await expect(summary.getByText(`Carried over from ${monthName(-2)}`)).toBeVisible();
    const carried = milliunits((await lineAmount(summary, /Carried over from/).textContent()) ?? "");
    const assigned = milliunits((await lineAmount(summary, /^Assigned/).textContent()) ?? "");
    const activity = milliunits((await lineAmount(summary, /^Activity/).textContent()) ?? "");
    const available = milliunits((await lineAmount(summary, /^Available/).textContent()) ?? "");
    expect(carried + assigned + activity).toBe(available);
  });

  test("Underfunded and Cost to Be Me include a new underfunded target", async ({ page }) => {
    await page.goto(`/budget?month=${utcMonthKey(0)}`);

    await page.getByRole("button", { name: "Add", exact: true }).nth(1).click();
    await page.getByLabel("Name", { exact: true }).fill("Month Summary Target");
    await page.getByRole("button", { name: "Add category" }).click();

    const row = page
      .getByText("Month Summary Target", { exact: true })
      .locator("xpath=ancestor::div[contains(@class,'grid-cols-2')][1]");
    await row.getByRole("button", { name: "Add target" }).click();
    const editor = page.getByRole("form", { name: "Target" });
    await editor.getByLabel("Amount").fill("90");
    await editor.getByRole("button", { name: "Save target" }).click();
    await expect(editor).toHaveCount(0);

    // Banner amounts are in <strong> via formatMilliunitsLtr (not <bdi>).
    const banner = page.getByRole("status").filter({ hasText: /still needed across/ });
    await expect(banner).toBeVisible();
    const needed = milliunits((await banner.locator("strong").first().textContent()) ?? "");
    expect(needed).toBeGreaterThanOrEqual(90_000);

    const { summary } = await openMonthSummary(page, 0);
    const underfunded = milliunits((await lineAmount(summary, /^Underfunded/).textContent()) ?? "");
    const costToBeMe = milliunits(
      (await summary
        .locator("div")
        .filter({ has: page.getByText("Cost to Be Me", { exact: true }) })
        .locator("bdi")
        .textContent()) ?? "",
    );
    expect(underfunded).toBeGreaterThanOrEqual(needed);
    expect(costToBeMe).toBeGreaterThanOrEqual(90_000);
  });
});
