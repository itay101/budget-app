import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test, expect, type Page } from "@playwright/test";

/**
 * Accessibility audit of the app's main screens, the same checks as the
 * Vercel Toolbar's Accessibility Audit (axe-core, WCAG 2.x A and AA), in
 * English and Hebrew, on a desktop and a phone. Read-only: it only visits
 * pages and opens the Ready to Assign drawer.
 *
 * Each page's violations are collected with expect.soft, so one run lists
 * everything that fails rather than stopping at the first page.
 */

const AXE_SOURCE = readFileSync(
  createRequire(__filename).resolve("axe-core/axe.min.js"),
  "utf8",
);

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

type Violation = {
  id: string;
  impact: string | null;
  help: string;
  nodes: { target: string[]; failureSummary?: string }[];
};

async function audit(page: Page): Promise<string[]> {
  await page.addScriptTag({ content: AXE_SOURCE });
  const violations = await page.evaluate(async (tags) => {
    const axe = (window as unknown as {
      axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Violation[] }> };
    }).axe;
    const result = await axe.run(document, { runOnly: { type: "tag", values: tags } });
    return result.violations;
  }, WCAG_TAGS);
  // One line per failing element, so a CI log reads as a to-do list.
  return violations.flatMap((v) =>
    v.nodes.map(
      (n) => `${v.id} (${v.impact}): ${v.help} at ${n.target.join(" ")}`,
    ),
  );
}

async function check(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  // Icon glyphs are a web font; let it settle so contrast reads the page as shown.
  await page.evaluate(() => document.fonts.ready);
  expect.soft(await audit(page), `${name} has accessibility violations`).toEqual([]);
}

const VIEWPORTS = {
  desktop: { width: 1280, height: 900 },
  phone: { width: 390, height: 844 },
} as const;

for (const locale of ["en", "he"] as const) {
  for (const [device, viewport] of Object.entries(VIEWPORTS)) {
    test(`main screens pass an accessibility audit (${locale}, ${device})`, async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(120_000);
      await context.addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseURL! }]);
      await page.setViewportSize(viewport);

      await page.goto("/budget");
      await check(page, "Budget");

      await page.locator("#ready-to-assign-card").click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await check(page, "Ready to Assign drawer");
      await page.keyboard.press("Escape");

      for (const path of [
        "/accounts",
        "/accounts/all",
        "/payees",
        "/reflect",
        "/reflect/income-expense",
        "/reflect/net-worth",
        "/reflect/age-of-money",
        "/connected-apps",
      ]) {
        await page.goto(path);
        await check(page, path);
      }

      // One account's register: reached through the accounts list.
      await page.goto("/accounts");
      await page.waitForLoadState("networkidle");
      const firstAccount = page.locator('main a[href^="/accounts/"]:not([href="/accounts/all"])').first();
      await page.goto((await firstAccount.getAttribute("href"))!);
      await check(page, "An account's register");
    });
  }
}
