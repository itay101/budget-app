import { prisma } from "@/lib/prisma";
import {
  accountStepDone,
  countAllAccounts,
  countOpenAccounts,
  gettingStartedState,
  hideGettingStarted,
  recordGettingStartedProgress,
  savedGettingStarted,
  markStatementAnalysisApplied,
  savedStatementAnalysis,
  statementStep,
} from "./gettingStarted";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    budget: { updateMany: jest.fn() },
    account: { count: jest.fn() },
    statementAnalysis: { findUnique: jest.fn(), update: jest.fn() },
  },
}));

const nothingSaved = { hiddenAt: null, accountAt: null, assignedAt: null };
const earlier = new Date("2026-12-20T09:00:00Z");

beforeEach(() => jest.clearAllMocks());

describe("gettingStartedState", () => {
  it("shows only the budget ticked on a new budget", () => {
    expect(gettingStartedState({ saved: nothingSaved, openAccounts: 0, readyToAssign: 0 })).toEqual({
      steps: { budget: true, account: false, assigned: false },
      allDone: false,
      show: true,
      toSave: { account: false, assigned: false },
    });
  });

  it("doesn't count assigning as done before there's an account, though Ready to Assign is zero", () => {
    expect(gettingStartedState({ saved: nothingSaved, openAccounts: 0, readyToAssign: 0 }).steps.assigned).toBe(false);
  });

  it("ticks the account the first time there is one, and asks to save it", () => {
    const state = gettingStartedState({ saved: nothingSaved, openAccounts: 1, readyToAssign: 1_500_000 });
    expect(state.steps).toEqual({ budget: true, account: true, assigned: false });
    expect(state.toSave).toEqual({ account: true, assigned: false });
    expect(state.show).toBe(true);
  });

  it("treats money assigned past zero as not done", () => {
    expect(gettingStartedState({ saved: nothingSaved, openAccounts: 1, readyToAssign: -10_000 }).steps.assigned).toBe(false);
  });

  it("is all done, and not shown, once Ready to Assign is zero with an account", () => {
    const state = gettingStartedState({ saved: nothingSaved, openAccounts: 2, readyToAssign: 0 });
    expect(state).toMatchObject({ allDone: true, show: false, toSave: { account: true, assigned: true } });
  });

  it("keeps a saved step ticked when the data no longer shows it, so progress never goes back", () => {
    const state = gettingStartedState({
      saved: { hiddenAt: null, accountAt: earlier, assignedAt: null },
      openAccounts: 0,
      readyToAssign: 0,
    });
    expect(state.steps.account).toBe(true);
    expect(state.toSave).toEqual({ account: false, assigned: false });
  });

  it("keeps assigning ticked once saved, even after new income lifts Ready to Assign", () => {
    const state = gettingStartedState({
      saved: { hiddenAt: null, accountAt: earlier, assignedAt: earlier },
      openAccounts: 1,
      readyToAssign: 2_000_000,
    });
    expect(state.steps.assigned).toBe(true);
    expect(state.allDone).toBe(true);
  });

  it("doesn't ask to save a step that's already saved", () => {
    const state = gettingStartedState({
      saved: { hiddenAt: null, accountAt: earlier, assignedAt: null },
      openAccounts: 1,
      readyToAssign: 5_000,
    });
    expect(state.toSave.account).toBe(false);
  });

  it("isn't shown once hidden, whatever the steps", () => {
    expect(
      gettingStartedState({ saved: { ...nothingSaved, hiddenAt: new Date() }, openAccounts: 0, readyToAssign: 0 }).show,
    ).toBe(false);
  });
});

describe("savedGettingStarted", () => {
  it("reads the saved progress from the budget row", () => {
    expect(
      savedGettingStarted({
        gettingStartedHiddenAt: null,
        gettingStartedAccountAt: earlier,
        gettingStartedAssignedAt: null,
      }),
    ).toEqual({ hiddenAt: null, accountAt: earlier, assignedAt: null });
  });
});

describe("recordGettingStartedProgress", () => {
  const now = new Date("2026-12-27T12:00:00Z");

  it("saves a newly done step only where it isn't saved yet", async () => {
    await recordGettingStartedProgress("budget-1", { toSave: { account: true, assigned: false }, allDone: false }, now);
    expect(prisma.budget.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.budget.updateMany).toHaveBeenCalledWith({
      where: { id: "budget-1", gettingStartedAccountAt: null },
      data: { gettingStartedAccountAt: now },
    });
  });

  it("saves the last step and hides the checklist once all are done", async () => {
    await recordGettingStartedProgress("budget-1", { toSave: { account: false, assigned: true }, allDone: true }, now);
    expect(prisma.budget.updateMany).toHaveBeenCalledWith({
      where: { id: "budget-1", gettingStartedAssignedAt: null },
      data: { gettingStartedAssignedAt: now },
    });
    expect(prisma.budget.updateMany).toHaveBeenCalledWith({
      where: { id: "budget-1", gettingStartedHiddenAt: null },
      data: { gettingStartedHiddenAt: now },
    });
  });

  it("writes nothing when nothing changed", async () => {
    await recordGettingStartedProgress("budget-1", { toSave: { account: false, assigned: false }, allDone: false }, now);
    expect(prisma.budget.updateMany).not.toHaveBeenCalled();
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

describe("statementStep", () => {
  it("offers to start the statement tool when no analysis is saved", () => {
    expect(statementStep(null)).toBe("start");
  });

  it("offers to pick up an analysis that isn't applied yet", () => {
    expect(statementStep({ applied: false })).toBe("resume");
  });

  it("is applied once the analysis's plan was added to the budget", () => {
    expect(statementStep({ applied: true })).toBe("applied");
  });
});

describe("gettingStartedState with a statement analysis in progress", () => {
  it("keeps the account step and the checklist open, even with every shekel assigned", () => {
    const state = gettingStartedState({ saved: nothingSaved, openAccounts: 3, readyToAssign: 0, statement: "resume" });
    expect(state.steps.account).toBe(false);
    expect(state.allDone).toBe(false);
    expect(state.show).toBe(true);
    // The account still counts as added, so it's saved for later.
    expect(state.toSave.account).toBe(true);
  });

  it("closes once the analysis's plan is applied", () => {
    const state = gettingStartedState({ saved: nothingSaved, openAccounts: 3, readyToAssign: 0, statement: "applied" });
    expect(state.allDone).toBe(true);
  });
});

describe("accountStepDone", () => {
  it("waits for the categories and goals while an analysis is in progress, even with an account", () => {
    expect(accountStepDone(true, "resume")).toBe(false);
    expect(accountStepDone(true, "applied")).toBe(true);
    expect(accountStepDone(true, "start")).toBe(true);
    expect(accountStepDone(false, "start")).toBe(false);
  });
});

describe("savedStatementAnalysis", () => {
  it("reads whether the Budget's saved analysis was applied", async () => {
    jest.mocked(prisma.statementAnalysis.findUnique).mockResolvedValue({ data: { version: 1, applied: true } } as never);
    await expect(savedStatementAnalysis("budget-1")).resolves.toEqual({ applied: true });
    expect(prisma.statementAnalysis.findUnique).toHaveBeenCalledWith({ where: { budgetId: "budget-1" }, select: { data: true } });

    jest.mocked(prisma.statementAnalysis.findUnique).mockResolvedValue({ data: { version: 1 } } as never);
    await expect(savedStatementAnalysis("budget-1")).resolves.toEqual({ applied: false });
  });

  it("is null when the Budget has no saved analysis", async () => {
    jest.mocked(prisma.statementAnalysis.findUnique).mockResolvedValue(null);
    await expect(savedStatementAnalysis("budget-1")).resolves.toBeNull();
  });
});

describe("markStatementAnalysisApplied", () => {
  it("marks the saved analysis applied, keeping the rest of it", async () => {
    jest.mocked(prisma.statementAnalysis.findUnique).mockResolvedValue({ data: { version: 1, step: "review" } } as never);
    await markStatementAnalysisApplied("budget-1");
    expect(prisma.statementAnalysis.update).toHaveBeenCalledWith({
      where: { budgetId: "budget-1" },
      data: { data: { version: 1, step: "review", applied: true } },
    });
  });

  it("does nothing when no analysis is saved", async () => {
    jest.mocked(prisma.statementAnalysis.findUnique).mockResolvedValue(null);
    await markStatementAnalysisApplied("budget-1");
    expect(prisma.statementAnalysis.update).not.toHaveBeenCalled();
  });
});
