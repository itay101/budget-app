import { prisma } from "@/lib/prisma";
import { recordAuditEntry } from "@/lib/audit";
import { startOverUser } from "./startOver";

const tx = { budget: { update: jest.fn() }, user: { update: jest.fn() } };

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    budget: { findMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/audit", () => ({
  recordAuditEntry: jest.fn(),
  diffFields: jest.fn((before: object, after: object) => ({ before, after })),
}));

const mockFindUser = jest.mocked(prisma.user.findUnique);
const now = new Date("2026-12-28T10:00:00Z");
const target = { id: "user-1", email: "someone@example.com", deactivatedAt: null, blockedAt: null, locale: "he" };

beforeEach(() => {
  jest.clearAllMocks();
  mockFindUser.mockResolvedValue(target as never);
  jest.mocked(prisma.budget.findMany).mockResolvedValue([
    { id: "b1", name: "Home" },
    { id: "b2", name: "Travel" },
  ] as never);
  jest.mocked(prisma.$transaction).mockImplementation((async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) as never);
});

it("archives every budget they own, in their language, and sends them to the start question", async () => {
  await expect(startOverUser("user-1", { id: "admin-id" }, now)).resolves.toEqual({ ok: true, archived: 2 });

  expect(prisma.budget.findMany).toHaveBeenCalledWith({
    where: { ownerId: "user-1", deleted: false, archivedAt: null },
    select: { id: true, name: true },
  });
  expect(tx.budget.update).toHaveBeenCalledWith({
    where: { id: "b1" },
    data: { name: "Home (בארכיון 2026-12-28)", archivedAt: now },
  });
  expect(tx.budget.update).toHaveBeenCalledTimes(2);
  expect(recordAuditEntry).toHaveBeenCalledWith(
    tx,
    expect.objectContaining({ budgetId: "b2", entityType: "BUDGET", action: "archived", actorId: "admin-id" }),
  );
  expect(tx.user.update).toHaveBeenCalledWith({
    where: { id: "user-1" },
    data: { startOverAt: now, defaultBudgetId: null },
  });
});

it("starts the App Admin's own account over too", async () => {
  mockFindUser.mockResolvedValue({ ...target, id: "admin-id", locale: null } as never);
  await expect(startOverUser("admin-id", { id: "admin-id" }, now)).resolves.toEqual({ ok: true, archived: 2 });
  expect(tx.budget.update).toHaveBeenCalledWith({
    where: { id: "b1" },
    data: { name: "Home (Archived 2026-12-28)", archivedAt: now },
  });
});

it("refuses a removed account, changing nothing", async () => {
  mockFindUser.mockResolvedValue({ ...target, deactivatedAt: new Date() } as never);
  await expect(startOverUser("user-1", { id: "admin-id" }, now)).resolves.toEqual({
    ok: false,
    error: { key: "userRemoved", values: { email: "someone@example.com" } },
  });
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
