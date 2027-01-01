import { monthSummaryFor, nextMonthCostToBeMe, type MonthSummaryRow } from "./monthSummary";
import { needFor, planTotals, type Target, type TargetRow } from "./targets";

const month = new Date(Date.UTC(2026, 10, 1)); // November 2026
const nextMonth = new Date(Date.UTC(2026, 11, 1)); // December 2026

const monthly = (amount: number, kind: Target["kind"] = "SET_ASIDE"): Target => ({
  kind,
  cadence: kind === "BALANCE" ? null : "MONTHLY",
  amount,
  weekday: null,
  dueDay: null,
  dueDate: null,
});

function row(overrides: Partial<MonthSummaryRow>): MonthSummaryRow {
  return {
    carriedIn: 0,
    budgeted: 0,
    activity: 0,
    available: 0,
    overspending: 0,
    creditOverspending: 0,
    target: null,
    need: null,
    ...overrides,
  };
}

/** A row whose Available follows from its parts, as getBudgetMonthRows' rows do. */
function consistentRow(carriedIn: number, budgeted: number, activity: number, extra: Partial<MonthSummaryRow> = {}) {
  const available = carriedIn + budgeted + activity;
  return row({ carriedIn, budgeted, activity, available, overspending: Math.max(0, -available), ...extra });
}

const noUncategorized = { carriedIn: 0, activity: 0, available: 0, cashOverspending: 0, creditOverspending: 0 };

describe("monthSummaryFor", () => {
  it("adds Carried Over, Assigned and Activity up to Available across every row", () => {
    const rows = [
      consistentRow(20_000, 50_000, -30_000), // ordinary
      consistentRow(0, 10_000, -25_000), // overspent this month
      consistentRow(5_000, 0, 0), // a hidden category's money
      consistentRow(0, 12_000, 40_000), // a Payment Category: derived activity
    ];
    const summary = monthSummaryFor({ rows, uncategorized: noUncategorized, nextMonthCostToBeMe: 0 });

    expect(summary).toMatchObject({ carriedOver: 25_000, assigned: 72_000, activity: -15_000 });
    expect(summary.available).toBe(summary.carriedOver + summary.assigned + summary.activity);
    expect(summary.available).toBe(rows.reduce((sum, r) => sum + r.available, 0));
  });

  it("carries nothing over from a category that was overspent last month", () => {
    // carriedIn is already max(0, Available(M−1)): an overspent category has 0.
    const summary = monthSummaryFor({
      rows: [consistentRow(0, 0, -10_000), consistentRow(8_000, 0, 0)],
      uncategorized: noUncategorized,
      nextMonthCostToBeMe: 0,
    });
    expect(summary.carriedOver).toBe(8_000);
  });

  it("counts the Uncategorized row, with nothing assigned and no target", () => {
    const summary = monthSummaryFor({
      rows: [consistentRow(0, 10_000, -10_000)],
      uncategorized: { carriedIn: 3_000, activity: -9_000, available: -6_000, cashOverspending: 4_000, creditOverspending: 2_000 },
      nextMonthCostToBeMe: 0,
    });
    expect(summary).toMatchObject({
      carriedOver: 3_000,
      assigned: 10_000,
      activity: -19_000,
      available: -6_000,
      cashOverspending: 4_000,
      creditOverspending: 2_000,
      underfunded: 4_000,
    });
  });

  it("keeps Credit Overspending apart from cash overspending and Underfunded", () => {
    const summary = monthSummaryFor({
      rows: [row({ available: -15_000, overspending: 5_000, creditOverspending: 10_000 })],
      uncategorized: noUncategorized,
      nextMonthCostToBeMe: 0,
    });
    expect(summary).toMatchObject({ cashOverspending: 5_000, creditOverspending: 10_000, underfunded: 5_000 });
  });

  it("reports 0 for both overspending lines when nothing is overspent", () => {
    const summary = monthSummaryFor({
      rows: [consistentRow(1_000, 2_000, -500)],
      uncategorized: noUncategorized,
      nextMonthCostToBeMe: 0,
    });
    expect(summary.cashOverspending).toBe(0);
    expect(summary.creditOverspending).toBe(0);
  });

  it("matches the budget page's Underfunded and Cost to Be Me", () => {
    const rent = monthly(100_000);
    const rentNeed = needFor(rent, { carriedIn: 0, assigned: 40_000 }, month);
    const rows = [
      consistentRow(0, 40_000, 0, { target: rent, need: rentNeed }),
      consistentRow(0, 0, -7_000),
    ];
    const summary = monthSummaryFor({ rows, uncategorized: noUncategorized, nextMonthCostToBeMe: 0 });
    const totals = planTotals(rows);

    expect(summary.underfunded).toBe(totals.underfunded);
    expect(summary.costToBeMe).toBe(totals.costToBeMe);
    expect(summary).toMatchObject({ underfunded: 67_000, costToBeMe: 100_000 });
  });

  it.each([
    ["higher", 150_000, 150_000],
    ["equal", 100_000, null],
    ["lower", 50_000, null],
  ])("shows next month's Cost to Be Me only when it is higher (%s)", (_case, next, shown) => {
    const rent = monthly(100_000);
    const summary = monthSummaryFor({
      rows: [row({ target: rent, need: needFor(rent, { carriedIn: 0, assigned: 0 }, month) })],
      uncategorized: noUncategorized,
      nextMonthCostToBeMe: next,
    });
    expect(summary.nextMonthCostToBeMe).toBe(shown);
  });
});

describe("nextMonthCostToBeMe", () => {
  const from = (startMonth: Date, target: Target): TargetRow => ({ ...target, startMonth });

  it("sums next month's asks, with this month's positive Available carried in", () => {
    const total = nextMonthCostToBeMe(
      [
        { targets: [from(month, monthly(50_000))], available: 20_000, assignedByMonth: undefined },
        // A refill asks for what next month's carry-in leaves.
        { targets: [from(month, monthly(30_000, "REFILL"))], available: 10_000, assignedByMonth: undefined },
        // Overspent: next month carries in nothing, so the refill asks for all of it.
        { targets: [from(month, monthly(25_000, "REFILL"))], available: -5_000, assignedByMonth: undefined },
      ],
      nextMonth,
    );
    expect(total).toBe(50_000 + 20_000 + 25_000);
  });

  it("asks for a refill's full amount when next month is still ahead (ADR 0048)", () => {
    const total = nextMonthCostToBeMe(
      [
        { targets: [from(month, monthly(50_000))], available: 20_000, assignedByMonth: undefined },
        { targets: [from(month, monthly(30_000, "REFILL"))], available: 10_000, assignedByMonth: undefined },
      ],
      nextMonth,
      true,
    );
    expect(total).toBe(50_000 + 30_000);
  });

  it("uses a target that only starts next month, and drops one removed from next month", () => {
    const none: Target = { ...monthly(0), kind: "NONE", cadence: null };
    const total = nextMonthCostToBeMe(
      [
        { targets: [from(nextMonth, monthly(40_000))], available: 0, assignedByMonth: undefined },
        { targets: [from(month, monthly(60_000)), from(nextMonth, none)], available: 0, assignedByMonth: undefined },
      ],
      nextMonth,
    );
    expect(total).toBe(40_000);
  });

  it("leaves undated Have a balance targets out, like this month's Cost to Be Me", () => {
    const balance = { ...monthly(500_000, "BALANCE") };
    const dated = { ...balance, dueDate: new Date(Date.UTC(2027, 0, 1)) };
    const total = nextMonthCostToBeMe(
      [
        { targets: [from(month, balance)], available: 0, assignedByMonth: undefined },
        { targets: [from(month, dated)], available: 100_000, assignedByMonth: undefined },
      ],
      nextMonth,
    );
    // Dated: (500 − 100) over December and January.
    expect(total).toBe(200_000);
  });
});

describe("monthSummaryFor's Expected Income (#184)", () => {
  const target = monthly(300_000);
  const rows = [row({ target, need: needFor(target, { carriedIn: 0, assigned: 0 }, month) })];

  it("leaves Expected Income and its difference null when none is set", () => {
    const summary = monthSummaryFor({ rows, uncategorized: noUncategorized, nextMonthCostToBeMe: 0 });
    expect(summary.costToBeMe).toBe(300_000);
    expect(summary).toMatchObject({ expectedIncome: null, expectedIncomeLeftOver: null });
  });

  it("is a surplus when Expected Income covers Cost to Be Me", () => {
    const summary = monthSummaryFor({
      rows,
      uncategorized: noUncategorized,
      nextMonthCostToBeMe: 0,
      expectedIncome: 500_000,
    });
    expect(summary).toMatchObject({ expectedIncome: 500_000, expectedIncomeLeftOver: 200_000 });
  });

  it("is a shortfall when Expected Income falls short of Cost to Be Me", () => {
    const summary = monthSummaryFor({
      rows,
      uncategorized: noUncategorized,
      nextMonthCostToBeMe: 0,
      expectedIncome: 0,
    });
    expect(summary).toMatchObject({ expectedIncome: 0, expectedIncomeLeftOver: -300_000 });
  });
});
