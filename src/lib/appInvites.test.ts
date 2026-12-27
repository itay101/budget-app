import { prisma } from "@/lib/prisma";
import {
  APP_INVITE_LINK_DAYS,
  appInviteLink,
  appInviteState,
  cancelAppInvite,
  hashAppInviteToken,
  markAppInviteUsed,
  newAppInviteToken,
  sendAppInvite,
} from "./appInvites";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findFirst: jest.fn() },
    appInvite: { findUnique: jest.fn(), create: jest.fn(), delete: jest.fn(), updateMany: jest.fn() },
  },
}));

const inviteUserByEmail = jest.fn();
const deleteUser = jest.fn();
jest.mock("@/lib/supabase/admin", () => ({
  createAdminClient: jest.fn(() => ({ auth: { admin: { inviteUserByEmail, deleteUser } } })),
}));

const mockUserFind = jest.mocked(prisma.user.findFirst);
const mockInviteFind = jest.mocked(prisma.appInvite.findUnique);
const mockInviteCreate = jest.mocked(prisma.appInvite.create);
const mockInviteDelete = jest.mocked(prisma.appInvite.delete);
const mockUpdateMany = jest.mocked(prisma.appInvite.updateMany);

const inviter = { id: "admin-id", email: "admin@example.com" };
const now = new Date("2026-12-19T10:00:00Z");

beforeEach(() => {
  jest.clearAllMocks();
  mockUserFind.mockResolvedValue(null);
  mockInviteFind.mockResolvedValue(null);
  inviteUserByEmail.mockResolvedValue({ data: { user: { id: "new-auth-id" } }, error: null });
  deleteUser.mockResolvedValue({ error: null });
  mockInviteCreate.mockImplementation((async ({ data }: { data: object }) => ({ id: "inv-1", createdAt: now, usedAt: null, ...data })) as never);
});

describe("tokens and links", () => {
  it("makes long, URL-safe, different tokens", () => {
    const a = newAppInviteToken();
    const b = newAppInviteToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(a).not.toBe(b);
  });

  it("hashes a token the same way every time, without keeping the token", () => {
    expect(hashAppInviteToken("abc")).toBe(hashAppInviteToken("abc"));
    expect(hashAppInviteToken("abc")).not.toContain("abc");
  });

  it("builds the welcome link on the app's own origin", () => {
    expect(appInviteLink("https://app.example.com", "tok")).toBe("https://app.example.com/welcome/tok");
  });
});

describe("appInviteState", () => {
  const expiresAt = new Date("2026-12-26T10:00:00Z");
  it("is pending before it expires and while unused", () => {
    expect(appInviteState({ usedAt: null, expiresAt }, now)).toBe("pending");
  });
  it("is expired from the expiry moment on", () => {
    expect(appInviteState({ usedAt: null, expiresAt }, expiresAt)).toBe("expired");
  });
  it("is used once used, even after expiry", () => {
    expect(appInviteState({ usedAt: now, expiresAt }, new Date("2027-01-10T00:00:00Z"))).toBe("used");
  });
});

describe("sendAppInvite", () => {
  it("emails the invite and stores only a hash of the link's token, expiring in 7 days", async () => {
    const result = await sendAppInvite({ email: " New@Example.com ", inviter, origin: "https://app.example.com", now });

    expect(inviteUserByEmail).toHaveBeenCalledWith("new@example.com", {
      redirectTo: "https://app.example.com/auth/callback",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const token = result.link.split("/welcome/")[1];
    const data = mockInviteCreate.mock.calls[0][0].data;
    expect(data.email).toBe("new@example.com");
    expect(data.tokenHash).toBe(hashAppInviteToken(token));
    expect(data.tokenHash).not.toBe(token);
    expect((data.expiresAt as Date).getTime() - now.getTime()).toBe(APP_INVITE_LINK_DAYS * 24 * 60 * 60 * 1000);
  });

  it("sends nothing to an email that already has an account", async () => {
    mockUserFind.mockResolvedValue({ id: "someone" } as never);
    const result = await sendAppInvite({ email: "taken@example.com", inviter, origin: "https://app.example.com" });
    expect(result).toEqual({ ok: false, error: { key: "appInviteAccountExists", values: { email: "taken@example.com" } } });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("treats Supabase's already-registered answer as an existing account", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { code: "email_exists", message: "exists" } });
    const result = await sendAppInvite({ email: "taken@example.com", inviter, origin: "https://app.example.com" });
    expect(result).toEqual({ ok: false, error: { key: "appInviteAccountExists", values: { email: "taken@example.com" } } });
    expect(mockInviteCreate).not.toHaveBeenCalled();
  });

  it("refuses a second invite while one is pending", async () => {
    mockInviteFind.mockResolvedValue({ id: "inv-0" } as never);
    const result = await sendAppInvite({ email: "new@example.com", inviter, origin: "https://app.example.com" });
    expect(result).toEqual({ ok: false, error: { key: "appInvitePending", values: { email: "new@example.com" } } });
  });

  it("refuses inviting yourself and an empty email", async () => {
    expect(await sendAppInvite({ email: "ADMIN@example.com", inviter, origin: "https://a.example" })).toEqual({
      ok: false,
      error: { key: "cantInviteYourself" },
    });
    expect(await sendAppInvite({ email: "  ", inviter, origin: "https://a.example" })).toEqual({
      ok: false,
      error: { key: "emailRequired" },
    });
  });

  it("undoes the Supabase user when the row can't be written", async () => {
    mockInviteCreate.mockRejectedValue(new Error("db down"));
    await expect(
      sendAppInvite({ email: "new@example.com", inviter, origin: "https://app.example.com" }),
    ).rejects.toThrow("db down");
    expect(deleteUser).toHaveBeenCalledWith("new-auth-id");
  });
});

describe("cancelAppInvite", () => {
  const base = { id: "inv-1", email: "new@example.com", tokenHash: "h", expiresAt: now, invitedBy: "admin-id", createdAt: now };

  it("deletes the unconfirmed Supabase user before the row for an unused invite", async () => {
    mockUserFind.mockResolvedValue({ id: "new-auth-id" } as never);
    await cancelAppInvite({ ...base, usedAt: null });
    expect(deleteUser).toHaveBeenCalledWith("new-auth-id");
    expect(mockInviteDelete).toHaveBeenCalledWith({ where: { id: "inv-1" } });
  });

  it("keeps the row when Supabase refuses, so the cancel can be retried", async () => {
    mockUserFind.mockResolvedValue({ id: "new-auth-id" } as never);
    deleteUser.mockResolvedValue({ error: { message: "nope" } });
    await expect(cancelAppInvite({ ...base, usedAt: null })).rejects.toThrow("nope");
    expect(mockInviteDelete).not.toHaveBeenCalled();
  });

  it("never deletes the account of someone who already used the invite", async () => {
    await cancelAppInvite({ ...base, usedAt: now });
    expect(deleteUser).not.toHaveBeenCalled();
    expect(mockInviteDelete).toHaveBeenCalled();
  });
});

describe("markAppInviteUsed", () => {
  it("marks only an unused invite for this email", async () => {
    await markAppInviteUsed({ email: "New@Example.com" }, now);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { email: "new@example.com", usedAt: null },
      data: { usedAt: now },
    });
  });
});
