import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";

jest.mock("next/headers", () => ({ cookies: jest.fn() }));

jest.mock("next/navigation", () => ({
  redirect: jest.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));

jest.mock("@/lib/e2eTestAuth", () => ({
  E2E_TEST_USER_COOKIE: "e2e-test-user",
  isE2ETestAuthEnabled: () => false,
}));

jest.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: jest.fn() } },
}));

const mockCreateClient = jest.mocked(createClient);
const mockRedirect = jest.mocked(redirect);
const mockFindUser = jest.mocked(prisma.user.findUnique);

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode(payload)}.sig`;
}

function signedIn(accessToken: string) {
  mockCreateClient.mockResolvedValue({
    auth: {
      getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }),
      getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: accessToken } } }),
    },
  } as never);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("getCurrentUser", () => {
  it("returns the user for a browser sign-in", async () => {
    signedIn(jwt({ sub: "user-1", role: "authenticated" }));
    mockFindUser.mockResolvedValue({ id: "user-1" } as never);

    await expect(getCurrentUser()).resolves.toEqual({ id: "user-1" });
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("sends a session holding an API Client's token to sign-in (#278)", async () => {
    signedIn(jwt({ sub: "user-1", role: "authenticated", client_id: "client-1" }));

    await expect(getCurrentUser()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/sign-in");
    expect(mockFindUser).not.toHaveBeenCalled();
  });
});
