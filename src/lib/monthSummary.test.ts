import { costToBeMeForMonth, monthSummaryFor, type MonthSummaryRow } from "./monthSummary";
import type { TargetRow } from "./targets";

const $ = (dollars: number) => dollars * 1000;

function row(over: Partial<MonthSummaryRow>): MonthSummaryRow {
  return {
    carriedIn: 0,
    assigned: 0,
    activity: 0,
    available: 0,
    cashOverspending: 0,
    creditOverspending: 0,
    ...over,
  };
}

describe("monthSummaryFor", () => {
  it("sums Carried Over + Assigned + Activity = Available across rows", () => {
    const summary = monthSummaryFor(
      [
        row({ carriedIn: $(80), assigned: $(50), activity: $(-20), available: $(110) }),
        row({ carriedIn: $(20), assigned: $(10), activity: $(-5), available: $(25) }),
        // Uncategorized: nothing assigned, cash overspend from a prior shortfall reset.
        row({ carriedIn: 0, assigned: 0, activity: $(-40), available: $(-40), cashOverspending: $(40) }),
      ],
      { underfunded: $(40), costToBeMe: $(100) },
      $(100),
    );

    expect(summary).toEqual({
      carriedOver: $(100),
      assigned: $(60),
      activity: $(-65),
      available: $(95),
      cashOverspending: $(40),
      creditOverspending: 0,
      underfunded: $(40),
      costToBeMe: $(100),
      nextMonthCostToBeMe: null,
    });
    expect(summary.carriedOver + summary.assigned + summary.activity).toBe(summary.available);
  });

  it("keeps cash and credit overspending separate, and never folds credit into Ready to Assign math", () => {
    const summary = monthSummaryFor(
      [
        row({
          carriedIn: $(100),
          assigned: 0,
          activity: $(-160),
          available: $(-60),
          cashOverspending: $(40),
          creditOverspending: $(60),
        }),
        row({ available: $(-25), cashOverspending: 0, creditOverspending: $(25) }),
      ],
      { underfunded: $(40), costToBeMe: 0 },
      0,
    );

    expect(summary.cashOverspending).toBe($(40));
    expect(summary.creditOverspending).toBe($(85));
    expect(summary.underfunded).toBe($(40));
  });

  it("includes a hidden category and a Payment Category the same as any other row", () => {
    const summary = monthSummaryFor(
      [
        row({ carriedIn: $(10), assigned: $(5), activity: 0, available: $(15) }),
        // Payment Category: covered card spend nets activity against the payment envelope.
        row({ carriedIn: 0, assigned: $(60), activity: $(-60), available: 0 }),
      ],
      { underfunded: 0, costToBeMe: 0 },
      0,
    );

    expect(summary.carriedOver).toBe($(10));
    expect(summary.assigned).toBe($(65));
    expect(summary.activity).toBe($(-60));
    expect(summary.available).toBe($(15));
  });

  it("shows next month's Cost to Be Me only when it is higher", () => {
    expect(
      monthSummaryFor([], { underfunded: 0, costToBeMe: $(200) }, $(250)).nextMonthCostToBeMe,
    ).toBe($(250));
    expect(
      monthSummaryFor([], { underfunded: 0, costToBeMe: $(200) }, $(200)).nextMonthCostToBeMe,
    ).toBeNull();
    expect(
      monthSummaryFor([], { underfunded: 0, costToBeMe: $(200) }, $(150)).nextMonthCostToBeMe,
    ).toBeNull();
  });
});

describe("costToBeMeForMonth", () => {
  const nov = new Date(Date.UTC(2026, 10, 1));
  const monthly = (amount: number): TargetRow => ({
    kind: "SET_ASIDE",
    cadence: "MONTHLY",
    amount,
    weekday: null,
    dueDay: null,
    dueDate: null,
    startMonth: new Date(Date.UTC(2026, 0, 1)),
  });

  it("sums next month's asks from carried-in Available, leaving undated balances out", () => {
    const undated: TargetRow = {
      kind: "BALANCE",
      cadence: null,
      amount: $(1000),
      weekday: null,
      dueDay: null,
      dueDate: null,
      startMonth: new Date(Date.UTC(2026, 0, 1)),
    };
    const refill: TargetRow = {
      kind: "REFILL",
      cadence: "MONTHLY",
      amount: $(500),
      weekday: null,
      dueDay: null,
      dueDate: null,
      startMonth: new Date(Date.UTC(2026, 0, 1)),
    };

    // Rent still needs its full monthly ask; groceries carried $200 so refill asks $300;
    // undated balance is left out of Cost to Be Me.
    expect(
      costToBeMeForMonth(
        [
          { available: $(50), targets: [monthly($(400))] },
          { available: $(200), targets: [refill] },
          { available: 0, targets: [undated] },
          { available: $(-20), targets: [] },
        ],
        nov,
      ),
    ).toBe($(400) + $(300));
  });

  it("treats overspent Available as zero carried-in for next month's refill ask", () => {
    const refill: TargetRow = {
      kind: "REFILL",
      cadence: "MONTHLY",
      amount: $(100),
      weekday: null,
      dueDay: null,
      dueDate: null,
      startMonth: new Date(Date.UTC(2026, 0, 1)),
    };
    expect(costToBeMeForMonth([{ available: $(-40), targets: [refill] }], nov)).toBe($(100));
  });
});
