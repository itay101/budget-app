import { test, expect } from "@playwright/test";

/**
 * The public REST API (#278, ADR 0022) only opens for a bearer token that
 * Supabase's OAuth server issued to an approved API Client. The e2e run
 * has no OAuth server, so these checks cover what can be seen without
 * one: the API refuses the signed-in browser session and anything that
 * isn't a valid token, in YNAB's error shape, the /budgets alias reaches
 * the same routes, and the Connected apps page opens from the sidebar.
 * Token checks with a valid token are unit tested (src/lib/api/bearer.test.ts).
 */
const UNAUTHORIZED = { error: { id: "401", name: "unauthorized", detail: "Unauthorized" } };

for (const path of ["/api/v1/user", "/api/v1/plans", "/api/v1/budgets/last-used/accounts"]) {
  test(`${path} refuses the browser session`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(401);
    expect(response.headers()["www-authenticate"]).toContain("Bearer");
    expect(await response.json()).toEqual(UNAUTHORIZED);
  });
}

test("the API refuses a token that isn't one Supabase issued", async ({ request }) => {
  const response = await request.get("/api/v1/plans", {
    headers: { Authorization: "Bearer not-a-real-token" },
  });
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual(UNAUTHORIZED);
});

test("Connected apps opens from the sidebar and starts empty", async ({ page }) => {
  await page.goto("/budget");
  await page.getByRole("link", { name: "Connected apps" }).first().click();
  await expect(page).toHaveURL(/\/connected-apps$/);
  await expect(page.getByRole("heading", { name: "Connected apps" })).toBeVisible();
  await expect(page.getByText("No apps are connected.")).toBeVisible();
});
