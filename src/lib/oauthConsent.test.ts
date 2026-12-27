import { createClient } from "@/lib/supabase/server";
import { saveApiGrant } from "@/lib/apiGrants";
import {
  approveAuthorizationRequest,
  consentPageRequest,
  consentRetryUrl,
  denyAuthorizationRequest,
  firstSearchParam,
  loadAuthorizationRequest,
} from "@/lib/oauthConsent";

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));
jest.mock("@/lib/apiGrants", () => ({ saveApiGrant: jest.fn() }));

const oauth = {
  getAuthorizationDetails: jest.fn(),
  approveAuthorization: jest.fn(),
  denyAuthorization: jest.fn(),
};
jest.mocked(createClient).mockResolvedValue({ auth: { oauth } } as never);
const mockSaveGrant = jest.mocked(saveApiGrant);

const details = {
  authorization_id: "auth-1",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  client: { id: "client-1", name: "My MCP", uri: "https://mcp.example", logo_uri: "" },
  user: { id: "user-1", email: "owner@example.com" },
  scope: "openid",
};

beforeEach(() => {
  oauth.getAuthorizationDetails.mockReset();
  oauth.approveAuthorization.mockReset();
  oauth.denyAuthorization.mockReset();
  mockSaveGrant.mockReset();
});

describe("loadAuthorizationRequest", () => {
  it("reads a request waiting for consent", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null });
    await expect(loadAuthorizationRequest("auth-1")).resolves.toEqual({
      kind: "consent",
      authorizationId: "auth-1",
      client: { id: "client-1", name: "My MCP", uri: "https://mcp.example" },
      redirectUri: "https://claude.ai/api/mcp/auth_callback",
      userId: "user-1",
    });
  });

  it("passes on Supabase's redirect when the user already consented", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: "https://mcp.example/callback?code=x" },
      error: null,
    });
    await expect(loadAuthorizationRequest("auth-1")).resolves.toEqual({
      kind: "redirect",
      url: "https://mcp.example/callback?code=x",
    });
  });

  it("is invalid when Supabase doesn't know the request, or there is none", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: null, error: new Error("not found") });
    await expect(loadAuthorizationRequest("auth-1")).resolves.toEqual({ kind: "invalid" });
    await expect(loadAuthorizationRequest("")).resolves.toEqual({ kind: "invalid" });
    expect(oauth.getAuthorizationDetails).toHaveBeenCalledTimes(1);
  });
});

describe("consentPageRequest", () => {
  it("treats another user's request as invalid", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null });
    await expect(consentPageRequest("someone-else", "auth-1")).resolves.toEqual({ kind: "invalid" });
    await expect(consentPageRequest("user-1", "auth-1")).resolves.toMatchObject({ kind: "consent" });
  });

  it("refuses a client whose redirect URL isn't on the app's list", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({
      data: { ...details, redirect_uri: "https://look-alike.example/api/mcp/auth_callback" },
      error: null,
    });
    await expect(consentPageRequest("user-1", "auth-1")).resolves.toEqual({
      kind: "notAllowed",
      clientName: "My MCP",
    });
  });

  it("lets Grok's self-registered client through", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({
      data: { ...details, redirect_uri: "https://grok.com/connectors-oauth-exchange-code/" },
      error: null,
    });
    await expect(consentPageRequest("user-1", "auth-1")).resolves.toMatchObject({ kind: "consent" });
  });

  it("passes on Supabase's redirect for a client already consented to", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: "https://claude.ai/api/mcp/auth_callback?code=x" },
      error: null,
    });
    await expect(consentPageRequest("user-1", "auth-1")).resolves.toEqual({
      kind: "redirect",
      url: "https://claude.ai/api/mcp/auth_callback?code=x",
    });
  });
});

describe("firstSearchParam and consentRetryUrl", () => {
  it("read the first value and point back to the page", () => {
    expect(firstSearchParam(["a", "b"])).toBe("a");
    expect(firstSearchParam(undefined)).toBe("");
    expect(consentRetryUrl("a b")).toBe("/oauth/consent?authorization_id=a%20b&error=1");
    expect(consentRetryUrl("")).toBe("/oauth/consent");
  });
});

describe("approveAuthorizationRequest", () => {
  it("approves, then records the grant and returns the client's redirect", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null });
    oauth.approveAuthorization.mockResolvedValue({
      data: { redirect_url: "https://mcp.example/callback?code=abc" },
      error: null,
    });

    await expect(approveAuthorizationRequest("user-1", "auth-1", "READ")).resolves.toBe(
      "https://mcp.example/callback?code=abc",
    );
    expect(mockSaveGrant).toHaveBeenCalledWith(
      "user-1",
      { id: "client-1", name: "My MCP", uri: "https://mcp.example" },
      "READ",
    );
    expect(oauth.approveAuthorization).toHaveBeenCalledWith("auth-1", { skipBrowserRedirect: true });
    expect(oauth.approveAuthorization.mock.invocationCallOrder[0]).toBeLessThan(
      mockSaveGrant.mock.invocationCallOrder[0],
    );
  });

  it("approves nothing without an access level or for another user's request", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null });
    await expect(approveAuthorizationRequest("user-1", "auth-1", null)).resolves.toBeNull();
    await expect(approveAuthorizationRequest("someone-else", "auth-1", "READ")).resolves.toBeNull();
    expect(mockSaveGrant).not.toHaveBeenCalled();
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
  });

  it("never approves a client whose redirect URL isn't on the app's list", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({
      data: { ...details, redirect_uri: "https://look-alike.example/callback" },
      error: null,
    });
    await expect(approveAuthorizationRequest("user-1", "auth-1", "READ_WRITE")).resolves.toBeNull();
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
    expect(mockSaveGrant).not.toHaveBeenCalled();
  });

  it("returns null and leaves the grant alone when Supabase refuses the approval", async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null });
    oauth.approveAuthorization.mockResolvedValue({ data: null, error: new Error("expired") });
    await expect(approveAuthorizationRequest("user-1", "auth-1", "READ_WRITE")).resolves.toBeNull();
    expect(mockSaveGrant).not.toHaveBeenCalled();
  });
});

describe("denyAuthorizationRequest", () => {
  it("denies and returns the client's redirect, recording nothing", async () => {
    oauth.denyAuthorization.mockResolvedValue({
      data: { redirect_url: "https://mcp.example/callback?error=access_denied" },
      error: null,
    });
    await expect(denyAuthorizationRequest("auth-1")).resolves.toBe(
      "https://mcp.example/callback?error=access_denied",
    );
    expect(oauth.denyAuthorization).toHaveBeenCalledWith("auth-1", { skipBrowserRedirect: true });
    expect(mockSaveGrant).not.toHaveBeenCalled();
  });

  it("returns null without a request or when Supabase refuses", async () => {
    await expect(denyAuthorizationRequest("")).resolves.toBeNull();
    oauth.denyAuthorization.mockResolvedValue({ data: null, error: new Error("gone") });
    await expect(denyAuthorizationRequest("auth-1")).resolves.toBeNull();
  });
});
