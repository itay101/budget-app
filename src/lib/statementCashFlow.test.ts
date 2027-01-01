import { bankCashFlow, cashFlowGoal } from "./statementCashFlow";
import type { StatementRow } from "./statementCards";

// Made-up rows: no real statement goes in this public repo (#336).
const row = (date: string, payeeName: string, amount: number): StatementRow => ({ date, payeeName, memo: "", amount });

describe("bankCashFlow", () => {
  it("averages money in and money out over the statement's months", () => {
    const flow = bankCashFlow([
      row("2026-06-02", "ישראכרט", -1_500_000),
      row("2026-06-15", "Salary", 12_000_000),
      row("2026-07-02", "ישראכרט", -1_800_000),
      row("2026-08-02", "ישראכרט", -1_200_000),
      row("2026-08-20", "Rent", -3_000_000),
    ]);
    expect(flow).toEqual({ income: 4_000_000, spending: 2_500_000 });
  });

  it("leaves a card issuer's refund out of income", () => {
    const flow = bankCashFlow([row("2026-06-02", "Cal", -1_000_000), row("2026-06-20", "Cal", 200_000)]);
    expect(flow).toEqual({ income: 0, spending: 1_000_000 });
  });
});

describe("cashFlowGoal", () => {
  it("starts with paying off the shortfall over the statement's months when more went out", () => {
    expect(cashFlowGoal({ income: 10_000_000, spending: 12_500_500 }, 6)).toEqual({ kind: "payOffDebt", amount: 15_003 });
  });

  it("starts with an emergency fund of three months' spending when money was left over", () => {
    expect(cashFlowGoal({ income: 12_000_000, spending: 9_000_000 }, 6)).toEqual({ kind: "emergencyFund", amount: 27_000 });
  });

  it("starts with none when the two are about even or nothing went out", () => {
    expect(cashFlowGoal({ income: 10_000_000, spending: 10_150_000 }, 6)).toBeNull();
    expect(cashFlowGoal({ income: 5_000_000, spending: 0 }, 6)).toBeNull();
  });
});
