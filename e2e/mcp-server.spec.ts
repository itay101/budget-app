import { test, expect } from "@playwright/test";

/**
 * The budget app's MCP endpoint (#282, ADR 0023) takes the same bearer
 * tokens as the REST API. The e2e run has no OAuth server, so these
 * checks cover the discovery handshake an MCP client starts with: the
 * endpoint refuses a request without a token and points at the protected
 * resource metadata, and that document names Supabase's OAuth server.
 * The tools themselves are unit tested (src/lib/mcp/*.test.ts).
 */
const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } },
};

test("the MCP endpoint refuses a request without a token and says where to sign in", async ({ request, baseURL }) => {
  const response = await request.post("/api/mcp", {
    data: initialize,
    headers: { Accept: "application/json, text/event-stream" },
  });
  expect(response.status()).toBe(401);
  const challenge = response.headers()["www-authenticate"];
  expect(challenge).toContain("Bearer");
  expect(challenge).toContain(`resource_metadata="${new URL(baseURL!).origin}/.well-known/oauth-protected-resource/api/mcp"`);
});

test("the MCP endpoint refuses a token that isn't one Supabase issued", async ({ request }) => {
  const response = await request.post("/api/mcp", {
    data: initialize,
    headers: { Accept: "application/json, text/event-stream", Authorization: "Bearer not-a-real-token" },
  });
  expect(response.status()).toBe(401);
});

for (const path of ["/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-protected-resource"]) {
  test(`${path} names the MCP endpoint and Supabase's OAuth server`, async ({ request, baseURL }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const metadata = await response.json();
    expect(metadata.resource).toBe(`${new URL(baseURL!).origin}/api/mcp`);
    expect(metadata.authorization_servers).toHaveLength(1);
    expect(metadata.authorization_servers[0]).toMatch(/\/auth\/v1$/);
    expect(metadata.scopes_supported).toEqual(["openid", "email"]);
  });
}
