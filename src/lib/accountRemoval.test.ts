import { prisma } from "@/lib/prisma";
import { softDeleteBudget } from "@/lib/budget";
import { revokeInvite } from "@/lib/invites";
import { recordAuditEntries } from "@/lib/audit";
import { deactivateUser, removeUser } from "./accountRemoval";

const tx = {
  budgetMembership: { deleteMany: jest.fn() },
  user: { update: jest.fn() },
};

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    budget: { findFirst: jest.fn(), findMany: jest.fn() },
    invite: { findMany: jest.fn() },
    budgetMembership: { findMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/budget", () => ({ softDeleteBudget: jest.fn() }));
jest.mock("@/lib/invites", () => ({ revokeInvite: jest.fn() }));
jest.mock("@/lib/audit", () => ({
  recordAuditEntries: jest.fn(),
  diffFields: jest.fn((before: object, after: object) => ({ before, after })),
}));

const deleteUser = jest.fn();
jest.mock("@/lib/supabase/admin", () => ({
  createAdminClient: jest.fn(() => ({ auth: { admin: { deleteUser } } })),
}));

const now = new Date("2026-12-28T10:00:00Z");

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.budget.findFirst).mockResolvedValue(null);
  jest.mocked(prisma.budget.findMany).mockResolvedValue([{ id: "b1" }] as never);
  jest.mocked(prisma.invite.findMany).mockResolvedValue([{ id: "inv-1" }] as never);
  jest.mocked(prisma.budgetMembership.findMany).mockResolvedValue([{ id: "m1", budgetId: "other" }] as never);
  jest.mocked(prisma.$transaction).mockImplementation((async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) as never);
  deleteUser.mockResolvedValue({ error: null });
});

it("deletes the User's own budgets and collaborations, deactivates them, then deletes their credentials", async () => {
  await expect(deactivateUser({ id: "user-1" }, "admin-id", now)).resolves.toEqual({ ok: true });

  expect(revokeInvite).toHaveBeenCalledWith({ id: "inv-1" }, "admin-id");
  expect(softDeleteBudget).toHaveBeenCalledWith("b1", "admin-id");
  expect(tx.budgetMembership.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
  expect(recordAuditEntries).toHaveBeenCalledWith(tx, [
    expect.objectContaining({ budgetId: "other", entityId: "m1", action: "collaborator removed", actorId: "admin-id" }),
  ]);
  expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { deactivatedAt: now } });
  expect(deleteUser).toHaveBeenCalledWith("user-1");
  expect(tx.user.update.mock.invocationCallOrder[0]).toBeLessThan(deleteUser.mock.invocationCallOrder[0]);
});

it("is refused, changing nothing, while they own a budget with collaborators", async () => {
  jest.mocked(prisma.budget.findFirst).mockResolvedValue({ name: "Household" } as never);
  await expect(deactivateUser({ id: "user-1" }, "user-1")).resolves.toEqual({ ok: false, blockingBudgetName: "Household" });
  expect(softDeleteBudget).not.toHaveBeenCalled();
  expect(prisma.$transaction).not.toHaveBeenCalled();
  expect(deleteUser).not.toHaveBeenCalled();
});

it("throws, leaving the User deactivated, when Supabase can't delete the credentials", async () => {
  deleteUser.mockResolvedValue({ error: { message: "down" } });
  await expect(deactivateUser({ id: "user-1" }, "user-1", now)).rejects.toThrow("Failed to delete account credentials: down");
  expect(tx.user.update).toHaveBeenCalled();
});

describe("removeUser", () => {
  const target = { id: "user-1", email: "someone@example.com", deactivatedAt: null, blockedAt: null };

  it("removes another User, acting as the App Admin", async () => {
    jest.mocked(prisma.user.findUnique).mockResolvedValue(target as never);
    await expect(removeUser("user-1", { id: "admin-id" })).resolves.toEqual({ ok: true });
    expect(softDeleteBudget).toHaveBeenCalledWith("b1", "admin-id");
    expect(deleteUser).toHaveBeenCalledWith("user-1");
  });

  it("names the email, not the budget, when they own a shared budget", async () => {
    jest.mocked(prisma.user.findUnique).mockResolvedValue(target as never);
    jest.mocked(prisma.budget.findFirst).mockResolvedValue({ name: "Household" } as never);
    await expect(removeUser("user-1", { id: "admin-id" })).resolves.toEqual({
      ok: false,
      error: { key: "userOwnsSharedBudget", values: { email: "someone@example.com" } },
    });
  });

  it("refuses the App Admin's own account and a removed one, changing nothing", async () => {
    jest.mocked(prisma.user.findUnique).mockResolvedValueOnce({ ...target, id: "admin-id" } as never);
    await expect(removeUser("admin-id", { id: "admin-id" })).resolves.toEqual({
      ok: false,
      error: { key: "cantManageYourself" },
    });
    jest.mocked(prisma.user.findUnique).mockResolvedValueOnce({ ...target, deactivatedAt: new Date() } as never);
    await expect(removeUser("user-1", { id: "admin-id" })).resolves.toEqual({
      ok: false,
      error: { key: "userRemoved", values: { email: "someone@example.com" } },
    });
    expect(prisma.budget.findFirst).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
