import { prisma } from "@/lib/prisma";
import { authenticateApiRequest, bearerToken } from "@/lib/api/bearer";
import { countApiRequest } from "@/lib/api/rateLimit";

const mockGetClaims = jest.fn();

jest.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getClaims: mockGetClaims } }),
}));

jest.mock("@/lib/api/rateLimit", () => ({ countApiRequest: jest.fn() }));

jest.mock("@/lib/prisma", () => ({
  prisma: { apiGrant: { findUnique: jest.fn() } },
}));

const mockFindUnique = jest.mocked(prisma.apiGrant.findUnique);

const user = { id: "user-1", email: "owner@example.com", deactivatedAt: null };
const grantRow = {
  id: "grant-1",
  userId: "user-1",
  clientId: "client-1",
  clientName: "My MCP",
  access: "READ",
  createdAt: new Date("2026-12-17"),
  updatedAt: new Date("2026-12-17"),
};

function request(authorization?: string): Request {
  return new Request("https://app.example/api/v1/plans", {
    headers: authorization ? { authorization } : {},
  });
}

function claims(overrides: Record<string, unknown> = {}) {
  return { data: { claims: { sub: "user-1", client_id: "client-1", role: "authenticated", ...overrides } }, error: null };
}

beforeEach(() => {
  mockGetClaims.mockReset();
  mockFindUnique.mockReset();
  jest.mocked(countApiRequest).mockReset();
});

describe("bearerToken", () => {
  it("reads a bearer token, in any case", () => {
    expect(bearerToken("Bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(bearerToken("bearer abc")).toBe("abc");
  });

  it("returns null for a missing or other kind of header", () => {
    expect(bearerToken(null)).toBeNull();
    expect(bearerToken("Basic dXNlcjpwYXNz")).toBeNull();
    expect(bearerToken("Bearer ")).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
  });
});

describe("authenticateApiRequest", () => {
  it("returns the user and grant for a valid API Client token", async () => {
    mockGetClaims.mockResolvedValue(claims());
    mockFindUnique.mockResolvedValue({ ...grantRow, user } as never);

    await expect(authenticateApiRequest(request("Bearer tok"))).resolves.toEqual({ user, grant: grantRow });
    expect(mockGetClaims).toHaveBeenCalledWith("tok");
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { userId_clientId: { userId: "user-1", clientId: "client-1" } },
      include: { user: true },
    });
  });

  it("refuses a request without a bearer token, before asking Supabase", async () => {
    await expect(authenticateApiRequest(request())).rejects.toMatchObject({ status: 401 });
    expect(mockGetClaims).not.toHaveBeenCalled();
  });

  it("refuses a token Supabase doesn't verify", async () => {
    mockGetClaims.mockResolvedValue({ data: null, error: new Error("expired") });
    await expect(authenticateApiRequest(request("Bearer tok"))).rejects.toMatchObject({ status: 401 });
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it.each([
    ["a browser sign-in (no client_id)", { client_id: undefined }],
    ["no subject", { sub: undefined }],
    ["an anonymous role", { role: "anon" }],
  ])("refuses %s", async (_label, overrides) => {
    mockGetClaims.mockResolvedValue(claims(overrides));
    await expect(authenticateApiRequest(request("Bearer tok"))).rejects.toMatchObject({ status: 401 });
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("refuses a client the user has no grant for", async () => {
    mockGetClaims.mockResolvedValue(claims());
    mockFindUnique.mockResolvedValue(null);
    await expect(authenticateApiRequest(request("Bearer tok"))).rejects.toMatchObject({ status: 401 });
  });

  it("refuses a deactivated user", async () => {
    mockGetClaims.mockResolvedValue(claims());
    mockFindUnique.mockResolvedValue({ ...grantRow, user: { ...user, deactivatedAt: new Date() } } as never);
    await expect(authenticateApiRequest(request("Bearer tok"))).rejects.toMatchObject({ status: 401 });
  });

  it("refuses a blocked user", async () => {
    mockGetClaims.mockResolvedValue(claims());
    mockFindUnique.mockResolvedValue({ ...grantRow, user: { ...user, blockedAt: new Date() } } as never);
    await expect(authenticateApiRequest(request("Bearer tok"))).rejects.toMatchObject({ status: 401 });
  });

  it("counts a request that passes against its grant's hourly allowance", async () => {
    mockGetClaims.mockResolvedValue(claims());
    mockFindUnique.mockResolvedValue({ ...grantRow, user } as never);
    await authenticateApiRequest(request("Bearer tok"));
    expect(countApiRequest).toHaveBeenCalledWith("grant-1");
  });

  it("counts nothing for a request it refuses", async () => {
    mockGetClaims.mockResolvedValue(claims());
    mockFindUnique.mockResolvedValue(null);
    await expect(authenticateApiRequest(request("Bearer tok"))).rejects.toMatchObject({ status: 401 });
    expect(countApiRequest).not.toHaveBeenCalled();
  });

  it("passes on the rate limit's 429", async () => {
    mockGetClaims.mockResolvedValue(claims());
    mockFindUnique.mockResolvedValue({ ...grantRow, user } as never);
    jest.mocked(countApiRequest).mockRejectedValue(Object.assign(new Error("too many"), { status: 429 }));
    await expect(authenticateApiRequest(request("Bearer tok"))).rejects.toMatchObject({ status: 429 });
  });
});
