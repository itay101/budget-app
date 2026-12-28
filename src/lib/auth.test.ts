import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "./auth";

jest.mock("next/headers", () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }));
jest.mock("next/navigation", () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));
jest.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: jest.fn() } } }));
jest.mock("@/lib/e2eTestAuth", () => ({ E2E_TEST_USER_COOKIE: "e2e", isE2ETestAuthEnabled: () => false }));
jest.mock("@/lib/api/tokenClaims", () => ({ isApiClientToken: () => false }));

const signOut = jest.fn(async () => ({ error: null }));
jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "user-1" } } }),
      getSession: async () => ({ data: { session: { access_token: "tok" } } }),
      signOut,
    },
  })),
}));

const mockFind = jest.mocked(prisma.user.findUnique);
const user = { id: "user-1", email: "someone@example.com", deactivatedAt: null, blockedAt: null };

beforeEach(() => jest.clearAllMocks());

it("returns the signed-in User", async () => {
  mockFind.mockResolvedValue(user as never);
  await expect(getCurrentUser()).resolves.toEqual(user);
  expect(signOut).not.toHaveBeenCalled();
});

it("signs a blocked User out and sends them to sign-in with the reason", async () => {
  mockFind.mockResolvedValue({ ...user, blockedAt: new Date() } as never);
  await expect(getCurrentUser()).rejects.toThrow("NEXT_REDIRECT /sign-in?error=blocked");
  expect(signOut).toHaveBeenCalled();
  expect(redirect).toHaveBeenCalledWith("/sign-in?error=blocked");
});
