import { authenticateApiRequest } from "@/lib/api/bearer";
import { tooManyRequests, unauthorized } from "@/lib/api/errors";
import { POST } from "@/app/api/mcp/route";

jest.mock("@/lib/api/bearer", () => ({ authenticateApiRequest: jest.fn() }));
jest.mock("@/lib/mcp/server", () => ({ createBudgetMcpServer: jest.fn() }));
jest.mock("@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js", () => ({
  WebStandardStreamableHTTPServerTransport: jest.fn(),
}));

const authenticate = authenticateApiRequest as jest.MockedFunction<typeof authenticateApiRequest>;

function request(): Request {
  return new Request("https://app.example.com/api/mcp", { method: "POST", body: "{}" });
}

describe("MCP endpoint when the bearer check refuses", () => {
  beforeEach(() => authenticate.mockReset());

  it("answers 401 with the metadata pointer when there is no valid token", async () => {
    authenticate.mockRejectedValue(unauthorized());
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain("https://app.example.com");
  });

  it("answers 429 with Retry-After when the app is over its hourly limit", async () => {
    authenticate.mockRejectedValue(tooManyRequests(1200));
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("1200");
    expect((await response.json()).error.id).toBe("429");
  });

  it("answers 500 when the check fails for another reason", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    authenticate.mockRejectedValue(new Error("database down"));
    const response = await POST(request());
    expect(response.status).toBe(500);
    consoleError.mockRestore();
  });
});
