import { prisma } from "@/lib/prisma";
import { blockUser, unblockUser } from "./userBlocking";

jest.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: jest.fn(), update: jest.fn() } },
}));

const updateUserById = jest.fn();
jest.mock("@/lib/supabase/admin", () => ({
  createAdminClient: jest.fn(() => ({ auth: { admin: { updateUserById } } })),
}));

const mockFind = jest.mocked(prisma.user.findUnique);
const mockUpdate = jest.mocked(prisma.user.update);

const admin = { id: "admin-id" };
const now = new Date("2026-12-28T10:00:00Z");
const target = { id: "user-1", email: "someone@example.com", deactivatedAt: null, blockedAt: null };

beforeEach(() => {
  jest.clearAllMocks();
  mockFind.mockResolvedValue(target as never);
  updateUserById.mockResolvedValue({ error: null });
});

describe("blockUser", () => {
  it("marks the User blocked, then bans them in Supabase Auth", async () => {
    await expect(blockUser("user-1", admin, now)).resolves.toEqual({ ok: true });
    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { blockedAt: now } });
    expect(updateUserById).toHaveBeenCalledWith("user-1", { ban_duration: "876000h" });
    expect(mockUpdate.mock.invocationCallOrder[0]).toBeLessThan(updateUserById.mock.invocationCallOrder[0]);
  });

  it("keeps the first block's time when pressed again, and bans again", async () => {
    mockFind.mockResolvedValue({ ...target, blockedAt: new Date("2026-12-01") } as never);
    await expect(blockUser("user-1", admin, now)).resolves.toEqual({ ok: true });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(updateUserById).toHaveBeenCalled();
  });

  it("refuses the App Admin's own account, a removed one and a missing one", async () => {
    mockFind.mockResolvedValueOnce({ ...target, id: "admin-id" } as never);
    await expect(blockUser("admin-id", admin)).resolves.toEqual({ ok: false, error: { key: "cantManageYourself" } });
    mockFind.mockResolvedValueOnce({ ...target, deactivatedAt: new Date() } as never);
    await expect(blockUser("user-1", admin)).resolves.toEqual({
      ok: false,
      error: { key: "userRemoved", values: { email: "someone@example.com" } },
    });
    mockFind.mockResolvedValueOnce(null);
    await expect(blockUser("gone", admin)).resolves.toEqual({ ok: false, error: { key: "userGone" } });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("stays blocked in the database when the Supabase ban fails", async () => {
    updateUserById.mockResolvedValue({ error: { message: "down" } });
    await expect(blockUser("user-1", admin, now)).rejects.toThrow("Failed to ban the auth user: down");
    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { blockedAt: now } });
  });
});

describe("unblockUser", () => {
  const blocked = { ...target, blockedAt: new Date("2026-12-27") };

  it("lifts the Supabase ban, then clears the mark", async () => {
    mockFind.mockResolvedValue(blocked as never);
    await expect(unblockUser("user-1", admin)).resolves.toEqual({ ok: true });
    expect(updateUserById).toHaveBeenCalledWith("user-1", { ban_duration: "none" });
    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { blockedAt: null } });
    expect(updateUserById.mock.invocationCallOrder[0]).toBeLessThan(mockUpdate.mock.invocationCallOrder[0]);
  });

  it("leaves them blocked when the Supabase call fails", async () => {
    mockFind.mockResolvedValue(blocked as never);
    updateUserById.mockResolvedValue({ error: { message: "down" } });
    await expect(unblockUser("user-1", admin)).rejects.toThrow("Failed to lift the auth user's ban: down");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("refuses the App Admin's own account", async () => {
    mockFind.mockResolvedValue({ ...blocked, id: "admin-id" } as never);
    await expect(unblockUser("admin-id", admin)).resolves.toEqual({ ok: false, error: { key: "cantManageYourself" } });
    expect(updateUserById).not.toHaveBeenCalled();
  });
});
