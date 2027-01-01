import { test, expect, type Locator, type Page } from "@playwright/test";

// The Month summary in the Ready to Assign drawer (#227, #181). Specs share
// one seeded database and earlier ones assign money, so figures are
// checked against each other (the summary's own sum, the budget page's
// Underfunded banner), not as fixed amounts.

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

/** The first line's label: what was left in categories in the month before (#393). */
function leftInCategories(offset: number) {
  return `Left in categories from ${monthName(offset - 1)}`;
}

/** "$1,234.56" / "-$40.00" → cents. */
function cents(text: string): number {
  const negative = /^[-−]/.test(text.trim());
  const value = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
  return negative ? -value : value;
}

/** The toolbar's Ready to Assign pill. Matched by its popup and amount, not
 * its name: on phones the label is hidden, so the name is just the amount. */
function pill(page: Page): Locator {
  return page.locator('button[aria-haspopup="dialog"]').filter({ hasText: /\$/ });
}

async function openSummary(page: Page, offset: number): Promise<{ drawer: Locator; section: Locator }> {
  await page.goto(`/budget?month=${utcMonthKey(offset)}`);
  await pill(page).click();
  const drawer = page.getByRole("dialog", { name: monthName(offset) });
  await expect(drawer).toBeVisible();
  return { drawer, section: drawer.locator('details[aria-label="Month summary"]') };
}

function line(section: Locator, label: string): Locator {
  return section.locator("tr").filter({ has: section.page().getByRole("rowheader", { name: label, exact: true }) });
}

async function lineCents(section: Locator, label: string): Promise<number> {
  return cents((await line(section, label).locator("td").textContent()) ?? "");
}

/** The budget page banner's Underfunded: still needed plus overspending. */
async function bannerUnderfunded(page: Page): Promise<number> {
  if (await page.getByText("Every target is funded this month.").isVisible()) return 0;
  const banner = page.getByRole("status").filter({ hasText: /still needed|overspending to cover/ });
  let total = 0;
  for (const amount of await banner.locator("strong").allTextContents()) total += cents(amount);
  return total;
}

test.describe("Month summary", () => {
  test("sits below the Breakdown, folded at first, with its lines in order", async ({ page }) => {
    const { drawer, section } = await openSummary(page, 0);

    // Both explaining sections start folded so the drawer opens short.
    await expect(section).not.toHaveAttribute("open", "");
    await section.locator("summary").click();
    await expect(section).toHaveAttribute("open", "");
    await expect(line(section, leftInCategories(0))).toBeVisible();
    const breakdownBox = await drawer.locator('details[aria-label="Breakdown"]').boundingBox();
    const summaryBox = await section.boundingBox();
    expect(summaryBox!.y).toBeGreaterThan(breakdownBox!.y);

    // Every line in #227's order; the optional ones only when shown.
    const order = [
      leftInCategories(0),
      "Assigned",
      "Activity",
      "Available",
      "Cash overspending",
      "Credit Overspending",
      "Underfunded",
      "Cost to Be Me",
      "Next month's Cost to Be Me",
    ];
    const labels = await section.getByRole("rowheader").allTextContents();
    expect(labels).toEqual(order.filter((label) => labels.includes(label)));
    for (const label of [leftInCategories(0), "Assigned", "Activity", "Available", "Underfunded", "Cost to Be Me"]) {
      expect(labels).toContain(label);
    }
  });

  for (const [when, offset] of [
    ["last month", -1],
    ["this month", 0],
    ["next month", 1],
  ] as const) {
    test(`adds up and matches the budget page's Underfunded in ${when}`, async ({ page }) => {
      const { section } = await openSummary(page, offset);
      await section.locator("summary").click();

      const carriedOver = await lineCents(section, leftInCategories(offset));
      const assigned = await lineCents(section, "Assigned");
      const activity = await lineCents(section, "Activity");
      expect(carriedOver).toBeGreaterThanOrEqual(0);
      expect(carriedOver + assigned + activity).toBe(await lineCents(section, "Available"));

      // A shown overspending line is never $0.
      for (const label of ["Cash overspending", "Credit Overspending"]) {
        if ((await line(section, label).count()) > 0) expect(await lineCents(section, label)).not.toBe(0);
      }

      const underfunded = await lineCents(section, "Underfunded");
      await page.keyboard.press("Escape");
      expect(underfunded).toBe(await bannerUnderfunded(page));
    });
  }

  test("starts collapsed in the phone bottom sheet and expands on tap", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { section } = await openSummary(page, 0);

    await expect(section).not.toHaveAttribute("open", "");
    await expect(line(section, leftInCategories(0))).toBeHidden();

    await section.locator("summary").click();
    await expect(section).toHaveAttribute("open", "");
    await expect(line(section, leftInCategories(0))).toBeVisible();
  });
});
