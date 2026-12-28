import { prisma } from "@/lib/prisma";
import {
  appUserStatus,
  arrivedBy,
  compareAppUsers,
  listAppUsers,
  startMessage,
  startProgress,
  type AppUserRow,
} from "./appUsers";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findMany: jest.fn() },
    appInvite: { findMany: jest.fn() },
  },
}));

const listUsers = jest.fn();
jest.mock("@/lib/supabase/admin", () => ({
  createAdminClient: jest.fn(() => ({ auth: { admin: { listUsers } } })),
}));

const mockUsers = jest.mocked(prisma.user.findMany);
const mockInvites = jest.mocked(prisma.appInvite.findMany);

function budget(overrides: Partial<Parameters<typeof startProgress>[0][number]> = {}) {
  return {
    archivedAt: null,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    gettingStartedHiddenAt: null,
    gettingStartedAccountAt: null,
    gettingStartedAssignedAt: null,
    ...overrides,
  };
}

function row(overrides: Partial<AppUserRow>): AppUserRow {
  return {
    id: "u",
    email: "u@example.com",
    joinedAt: new Date("2026-12-01T00:00:00Z"),
    lastSignInAt: null,
    arrivedBy: "other",
    ownedBudgets: 0,
    archivedBudgets: 0,
    sharedBudgets: 0,
    start: { kind: "noBudget" },
    status: "active",
    isYou: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockInvites.mockResolvedValue([] as never);
  listUsers.mockResolvedValue({ data: { users: [] }, error: null });
});

describe("arrivedBy", () => {
  it("names an App Invite first, then a shared budget, then neither", () => {
    expect(arrivedBy({ usedAppInvite: true, sharedBudgets: 2 })).toBe("appInvite");
    expect(arrivedBy({ usedAppInvite: false, sharedBudgets: 1 })).toBe("sharedBudget");
    expect(arrivedBy({ usedAppInvite: false, sharedBudgets: 0 })).toBe("other");
  });
});

describe("startProgress", () => {
  it("is still ahead when they own no budget, or only archives", () => {
    expect(startProgress([])).toEqual({ kind: "noBudget" });
    expect(startProgress([budget({ archivedAt: new Date() })])).toEqual({ kind: "noBudget" });
  });

  it("counts the saved steps of the newest budget that isn't an archive", () => {
    const older = budget({
      createdAt: new Date("2026-11-01T00:00:00Z"),
      gettingStartedAccountAt: new Date(),
      gettingStartedAssignedAt: new Date(),
    });
    const newer = budget({ createdAt: new Date("2026-12-20T00:00:00Z"), gettingStartedAccountAt: new Date() });
    const newestArchive = budget({ createdAt: new Date("2026-12-27T00:00:00Z"), archivedAt: new Date() });
    expect(startProgress([older, newestArchive, newer])).toEqual({ kind: "inProgress", done: 2 });
  });

  it("is done when every step is saved, even if the checklist was hidden", () => {
    expect(
      startProgress([
        budget({
          gettingStartedHiddenAt: new Date(),
          gettingStartedAccountAt: new Date(),
          gettingStartedAssignedAt: new Date(),
        }),
      ]),
    ).toEqual({ kind: "done" });
  });

  it("is hidden when the checklist was hidden before every step was done", () => {
    expect(startProgress([budget({ gettingStartedHiddenAt: new Date() })])).toEqual({ kind: "hidden", done: 1 });
  });
});

describe("appUserStatus", () => {
  it("reads removed over blocked, and active when neither is set", () => {
    expect(appUserStatus({ deactivatedAt: new Date(), blockedAt: new Date() })).toBe("removed");
    expect(appUserStatus({ deactivatedAt: null, blockedAt: new Date() })).toBe("blocked");
    expect(appUserStatus({ deactivatedAt: null, blockedAt: null })).toBe("active");
  });
});

describe("startMessage", () => {
  it("gives the step counts only where the message shows them", () => {
    expect(startMessage({ kind: "inProgress", done: 2 })).toEqual({ key: "inProgress", values: { done: 2, total: 3 } });
    expect(startMessage({ kind: "hidden", done: 1 })).toEqual({ key: "hidden", values: { done: 1, total: 3 } });
    expect(startMessage({ kind: "done" })).toEqual({ key: "done", values: {} });
    expect(startMessage({ kind: "noBudget" })).toEqual({ key: "noBudget", values: {} });
  });
});

describe("compareAppUsers", () => {
  it("puts the newest sign-in first and people who never signed in last", () => {
    const never = row({ id: "never", joinedAt: new Date("2026-12-10T00:00:00Z") });
    const neverOlder = row({ id: "never-older", joinedAt: new Date("2026-12-01T00:00:00Z") });
    const recent = row({ id: "recent", lastSignInAt: new Date("2026-12-27T00:00:00Z") });
    const old = row({ id: "old", lastSignInAt: new Date("2026-12-02T00:00:00Z") });
    expect([never, old, neverOlder, recent].sort(compareAppUsers).map((user) => user.id)).toEqual([
      "recent",
      "old",
      "never",
      "never-older",
    ]);
  });
});

describe("listAppUsers", () => {
  it("turns each User into account facts, with sign-ins from every page of Supabase Auth", async () => {
    mockUsers.mockResolvedValue([
      {
        id: "admin-id",
        email: "admin@example.com",
        createdAt: new Date("2026-09-01T00:00:00Z"),
        deactivatedAt: null,
        ownedBudgets: [budget({ gettingStartedHiddenAt: new Date() }), budget({ archivedAt: new Date() })],
        memberships: [],
      },
      {
        id: "invited-id",
        email: "New@Example.com",
        createdAt: new Date("2026-12-20T00:00:00Z"),
        deactivatedAt: null,
        blockedAt: new Date("2026-12-27T09:00:00Z"),
        ownedBudgets: [budget({ gettingStartedAccountAt: new Date() })],
        memberships: [{ id: "m1" }],
      },
      {
        id: "gone-id",
        email: "gone@example.com",
        createdAt: new Date("2026-10-01T00:00:00Z"),
        deactivatedAt: new Date("2026-11-01T00:00:00Z"),
        ownedBudgets: [],
        memberships: [],
      },
    ] as never);
    mockInvites.mockResolvedValue([{ email: "new@example.com" }] as never);
    const fullPage = Array.from({ length: 1000 }, (_, i) => ({ id: `other-${i}`, last_sign_in_at: null }));
    listUsers
      .mockResolvedValueOnce({
        data: { users: [...fullPage.slice(1), { id: "admin-id", last_sign_in_at: "2026-12-28T08:00:00Z" }] },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          users: [
            { id: "invited-id", last_sign_in_at: "2026-12-27T08:00:00Z" },
            { id: "gone-id", last_sign_in_at: "2026-10-30T08:00:00Z" },
          ],
        },
        error: null,
      });

    const users = await listAppUsers("admin-id");

    expect(listUsers).toHaveBeenCalledTimes(2);
    expect(listUsers).toHaveBeenNthCalledWith(2, { page: 2, perPage: 1000 });
    expect(users.map((user) => user.id)).toEqual(["admin-id", "invited-id", "gone-id"]);
    expect(users[0]).toMatchObject({
      isYou: true,
      arrivedBy: "other",
      ownedBudgets: 1,
      archivedBudgets: 1,
      sharedBudgets: 0,
      start: { kind: "hidden", done: 1 },
      status: "active",
      lastSignInAt: new Date("2026-12-28T08:00:00Z"),
    });
    expect(users[1]).toMatchObject({
      isYou: false,
      arrivedBy: "appInvite",
      ownedBudgets: 1,
      sharedBudgets: 1,
      start: { kind: "inProgress", done: 2 },
      status: "blocked",
    });
    expect(users[2]).toMatchObject({ status: "removed", lastSignInAt: null, start: { kind: "noBudget" } });
  });

  it("reads only Budgets that aren't deleted, shared ones that aren't archives, and only used App Invites", async () => {
    mockUsers.mockResolvedValue([] as never);
    await listAppUsers("admin-id");
    const query = mockUsers.mock.calls[0][0] as { select: { ownedBudgets: { where: object }; memberships: { where: object } } };
    expect(query.select.ownedBudgets.where).toEqual({ deleted: false });
    expect(query.select.memberships.where).toEqual({ budget: { deleted: false, archivedAt: null } });
    expect(mockInvites).toHaveBeenCalledWith({ where: { usedAt: { not: null } }, select: { email: true } });
  });

  it("fails loudly when Supabase Auth can't be listed", async () => {
    mockUsers.mockResolvedValue([] as never);
    listUsers.mockResolvedValue({ data: { users: [] }, error: { message: "boom" } });
    await expect(listAppUsers("admin-id")).rejects.toThrow("Failed to list auth users: boom");
  });
});
