import type { AccountType } from "@prisma/client";
import { accountGroup, groupAccounts } from "./accountGroups";

const account = (id: string, type: AccountType, balance: number, onBudget = true) => ({ id, type, balance, onBudget });

describe("accountGroup (#403)", () => {
  it("puts cards and lines of credit in Credit", () => {
    expect(accountGroup({ type: "CREDIT_CARD", onBudget: true })).toBe("credit");
    expect(accountGroup({ type: "LINE_OF_CREDIT", onBudget: true })).toBe("credit");
  });

  it("puts every other on-budget account in Cash", () => {
    for (const type of ["CHECKING", "SAVINGS", "CASH", "OTHER"] as const) {
      expect(accountGroup({ type, onBudget: true })).toBe("cash");
    }
  });

  it("puts off-budget accounts in Tracking, whatever their type", () => {
    expect(accountGroup({ type: "SAVINGS", onBudget: false })).toBe("tracking");
    expect(accountGroup({ type: "CREDIT_CARD", onBudget: false })).toBe("tracking");
  });
});

describe("accountGroup: loans (ADR 0050)", () => {
  it("puts loan accounts in Loans, not Tracking", () => {
    expect(accountGroup({ type: "MORTGAGE", onBudget: false })).toBe("loans");
    expect(accountGroup({ type: "OTHER_DEBT", onBudget: false })).toBe("loans");
    expect(accountGroup({ type: "LIABILITY", onBudget: false })).toBe("tracking");
  });

  it("orders Loans between Credit and Tracking", () => {
    const groups = groupAccounts([
      account("broker", "OTHER", 50_000, false),
      account("home", "MORTGAGE", -900_000, false),
      account("card", "CREDIT_CARD", -3_000),
    ]);
    expect(groups.map((g) => g.group)).toEqual(["credit", "loans", "tracking"]);
  });
});

describe("groupAccounts (#403)", () => {
  it("orders Cash, Credit, Tracking with totals, keeping each group's account order", () => {
    const groups = groupAccounts([
      account("card", "CREDIT_CARD", -3_000),
      account("checking", "CHECKING", 10_000),
      account("broker", "OTHER", 50_000, false),
      account("savings", "SAVINGS", 2_500),
    ]);
    expect(groups.map((g) => [g.group, g.total, g.accounts.map((a) => a.id)])).toEqual([
      ["cash", 12_500, ["checking", "savings"]],
      ["credit", -3_000, ["card"]],
      ["tracking", 50_000, ["broker"]],
    ]);
  });

  it("leaves out empty groups", () => {
    expect(groupAccounts([account("checking", "CHECKING", 1_000)]).map((g) => g.group)).toEqual(["cash"]);
    expect(groupAccounts([])).toEqual([]);
  });
});
