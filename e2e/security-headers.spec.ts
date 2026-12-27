import { expect, test } from "@playwright/test";

// Security headers (#309): every page, including the OAuth consent page,
// refuses to be framed by another site and carries the basic hardening
// headers from next.config.mjs.
for (const path of ["/sign-in", "/oauth/consent", "/budget"]) {
  test(`${path} sends the security headers`, async ({ request }) => {
    const response = await request.get(path, { maxRedirects: 0 });
    const headers = response.headers();
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  });
}

test("the REST API sends the security headers too", async ({ request }) => {
  const response = await request.get("/api/v1/plans");
  expect(response.status()).toBe(401);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
});
