import { prisma } from "@/lib/prisma";
import { countAllAccounts, countOpenAccounts, gettingStartedState, hideGettingStarted } from "./gettingStarted";

jest.mock("@/lib/prisma", () => ({
  prisma: { budget: { updateMany: jest.fn() }, account: { count: jest.fn() } },
}));

describe("gettingStartedState", () => {
  it("shows only the budget ticked on a new budget", () => {
    expect(gettingStartedState({ hiddenAt: null, openAccounts: 0, readyToAssign: 0 })).toEqual({
      steps: { budget: true, account: false, assigned: false },
      allDone: false,
      show: true,
    });
  });

  it("doesn't count assigning as done before there's an account, though Ready to Assign is zero", () => {
    expect(gettingStartedState({ hiddenAt: null, openAccounts: 0, readyToAssign: 0 }).steps.assigned).toBe(false);
  });

  it("ticks the account, and waits for Ready to Assign to reach zero", () => {
    const state = gettingStartedState({ hiddenAt: null, openAccounts: 1, readyToAssign: 1_500_000 });
    expect(state.steps).toEqual({ budget: true, account: true, assigned: false });
    expect(state.show).toBe(true);
  });

  it("treats money assigned past zero as not done", () => {
    expect(gettingStartedState({ hiddenAt: null, openAccounts: 1, readyToAssign: -10_000 }).steps.assigned).toBe(false);
  });

  it("is all done, and not shown, once Ready to Assign is zero with an account", () => {
    expect(gettingStartedState({ hiddenAt: null, openAccounts: 2, readyToAssign: 0 })).toEqual({
      steps: { budget: true, account: true, assigned: true },
      allDone: true,
      show: false,
    });
  });

  it("isn't shown once hidden, whatever the steps", () => {
    expect(gettingStartedState({ hiddenAt: new Date(), openAccounts: 0, readyToAssign: 0 }).show).toBe(false);
  });
});

describe("hideGettingStarted", () => {
  it("hides it once, leaving an earlier hide as it was", async () => {
    const now = new Date("2026-12-27T12:00:00Z");
    await hideGettingStarted("budget-1", now);
    expect(prisma.budget.updateMany).toHaveBeenCalledWith({
      where: { id: "budget-1", gettingStartedHiddenAt: null },
      data: { gettingStartedHiddenAt: now },
    });
  });
});

describe("account counts", () => {
  it("counts open accounts for the account step, and all accounts for the currency lock", async () => {
    await countOpenAccounts("budget-1");
    expect(prisma.account.count).toHaveBeenCalledWith({ where: { budgetId: "budget-1", closed: false } });
    await countAllAccounts("budget-1");
    expect(prisma.account.count).toHaveBeenLastCalledWith({ where: { budgetId: "budget-1" } });
  });
});
