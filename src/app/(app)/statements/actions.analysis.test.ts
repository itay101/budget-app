import { clearStatementAnalysis, saveStatementAnalysis } from "./actions";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess } from "@/lib/authorization";

/** Saving and clearing the Statement Tool's analysis (ADR 0032). */

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/authorization", () => ({ requireBudgetAccess: jest.fn() }));
// The AI calls and the other writes aren't under test here.
jest.mock("@/lib/importColumnDetectionCall", () => ({ callColumnDetection: jest.fn() }));
jest.mock("@/lib/payeeSortingCall", () => ({ callPayeeSorting: jest.fn() }));
jest.mock("../accounts/createAccountRecord", () => ({ createAccountRecord: jest.fn() }));
jest.mock("./applyStatementPlan", () => ({ applyPlanRecords: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: { statementAnalysis: { upsert: jest.fn(), deleteMany: jest.fn() } },
}));

const analysis = {
  version: 1,
  step: "spending",
  months: 3,
  payees: [
    {
      key: "netflix",
      name: "Netflix",
      total: 50_000,
      count: 1,
      cardLump: false,
      byMonth: { "2026-07": 50_000 },
      largest: { date: "2026-07-09", amount: 50_000 },
    },
  ],
  groups: {},
  sorted: false,
  goals: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user: { id: "u-1" }, budget: { id: "b-1" } } as never);
});

describe("saveStatementAnalysis", () => {
  it("replaces the Budget's one saved analysis after checking access", async () => {
    await saveStatementAnalysis({ budgetId: "b-1", analysis });
    expect(requireBudgetAccess).toHaveBeenCalledWith("b-1");
    expect(prisma.statementAnalysis.upsert).toHaveBeenCalledWith({
      where: { budgetId: "b-1" },
      create: { budgetId: "b-1", data: analysis },
      update: { data: analysis },
    });
  });

  it("refuses an analysis that doesn't check out, and saves nothing", async () => {
    await expect(saveStatementAnalysis({ budgetId: "b-1", analysis: { ...analysis, step: "upload" } })).rejects.toThrow();
    expect(prisma.statementAnalysis.upsert).not.toHaveBeenCalled();
  });
});

describe("clearStatementAnalysis", () => {
  it("removes the Budget's saved analysis", async () => {
    await clearStatementAnalysis({ budgetId: "b-1" });
    expect(prisma.statementAnalysis.deleteMany).toHaveBeenCalledWith({ where: { budgetId: "b-1" } });
  });
});
