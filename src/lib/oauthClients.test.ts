import { ALLOWED_REDIRECT_URIS, isAllowedRedirectUri } from "@/lib/oauthClients";

describe("isAllowedRedirectUri", () => {
  it("allows Claude's, Grok's and Grok Bot's callbacks", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("https://grok.com/connectors-oauth-exchange-code/")).toBe(true);
    expect(isAllowedRedirectUri("https://www.cursor.com/agents/mcp/oauth/callback")).toBe(true);
    for (const uri of ALLOWED_REDIRECT_URIS) expect(isAllowedRedirectUri(uri)).toBe(true);
  });

  it("ignores a trailing slash", () => {
    expect(isAllowedRedirectUri("https://grok.com/connectors-oauth-exchange-code")).toBe(true);
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback/")).toBe(true);
  });

  it("refuses another host, path or scheme", () => {
    expect(isAllowedRedirectUri("https://evil.example/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirectUri("https://claude.ai.evil.example/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirectUri("https://grok.com/connectors-oauth-exchange-code/other")).toBe(false);
    expect(isAllowedRedirectUri("https://grok.com/")).toBe(false);
    expect(isAllowedRedirectUri("https://www.cursor.com/agents/other/callback")).toBe(false);
    expect(isAllowedRedirectUri("http://localhost:8787/callback")).toBe(false);
    expect(isAllowedRedirectUri("http://claude.ai/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirectUri("https://claude.ai:8443/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirectUri("https://user:pass@claude.ai/api/mcp/auth_callback")).toBe(false);
  });

  it("refuses what isn't a URL", () => {
    expect(isAllowedRedirectUri("")).toBe(false);
    expect(isAllowedRedirectUri(null)).toBe(false);
    expect(isAllowedRedirectUri(undefined)).toBe(false);
    expect(isAllowedRedirectUri("not a url")).toBe(false);
  });
});
