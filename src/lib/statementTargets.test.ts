import {
  isRareCost,
  monthlyShare,
  nextYearlyDate,
  roundUpToUnit,
  suggestedTarget,
  trimmedTarget,
  wantsTrim,
} from "./statementTargets";
import type { GroupSpend } from "./statementSpending";

// Made-up figures only: no real statement goes in this public repo (#336).
const spend = (byMonth: Record<string, number>, largest = { date: "2026-07-14", amount: 0 }): GroupSpend => ({
  group: "groceries",
  total: Object.values(byMonth).reduce((a, b) => a + b, 0),
  byMonth,
  largest,
});
const today = new Date(Date.UTC(2026, 11, 27));

describe("roundUpToUnit", () => {
  it("rounds milliunits up to a whole unit", () => {
    expect(roundUpToUnit(16_667)).toBe(17_000);
    expect(roundUpToUnit(435_000)).toBe(435_000);
    expect(roundUpToUnit(1)).toBe(1_000);
  });
});

describe("isRareCost", () => {
  it("is a cost seen in one or two months, unless that's every month of the statement", () => {
    expect(isRareCost(spend({ "2026-06": 1 }), 6)).toBe(true);
    expect(isRareCost(spend({ "2026-06": 1, "2026-09": 1 }), 6)).toBe(true);
    expect(isRareCost(spend({ "2026-06": 1, "2026-07": 1, "2026-08": 1 }), 6)).toBe(false);
    expect(isRareCost(spend({ "2026-06": 1, "2026-07": 1 }), 2)).toBe(false);
  });
});

describe("nextYearlyDate", () => {
  it("is the date's month and day next time round, from today on", () => {
    expect(nextYearlyDate("2026-07-14", today)).toEqual(new Date(Date.UTC(2027, 6, 14)));
    expect(nextYearlyDate("2026-12-27", today)).toEqual(new Date(Date.UTC(2026, 11, 27)));
    expect(nextYearlyDate("2024-02-29", new Date(Date.UTC(2026, 3, 1)))).toEqual(new Date(Date.UTC(2027, 1, 28)));
  });
});

describe("suggestedTarget", () => {
  it("sets aside a regular cost's monthly average, rounded up", () => {
    const target = suggestedTarget(spend({ "2026-06": 300_000, "2026-07": 450_000, "2026-08": 150_001 }), 3, today);
    expect(target).toEqual({ kind: "SET_ASIDE", cadence: "MONTHLY", amount: 301_000, dueDate: null, weekday: null, dueDay: null });
  });

  it("sets aside a rare cost yearly, due when its biggest charge was paid", () => {
    const target = suggestedTarget(
      spend({ "2026-07": 1_200_000, "2026-08": 300_000 }, { date: "2026-07-14", amount: 1_200_000 }),
      6,
      today,
    );
    expect(target).toEqual({
      kind: "SET_ASIDE",
      cadence: "YEARLY",
      amount: 1_500_000,
      dueDate: new Date(Date.UTC(2027, 6, 14)),
      weekday: null,
      dueDay: null,
    });
  });
});

describe("monthlyShare", () => {
  it("is a monthly target's amount, a twelfth of a yearly one, and nothing for a balance", () => {
    const base = { weekday: null, dueDay: null, dueDate: null };
    expect(monthlyShare({ ...base, kind: "SET_ASIDE", cadence: "MONTHLY", amount: 50_000 })).toBe(50_000);
    expect(monthlyShare({ ...base, kind: "SET_ASIDE", cadence: "YEARLY", amount: 1_200_001 })).toBe(100_001);
    expect(monthlyShare({ ...base, kind: "BALANCE", cadence: null, amount: 9_000_000 })).toBe(0);
  });
});

describe("wantsTrim", () => {
  it("is the share that closes the shortfall, at most 20%, and 0 with none", () => {
    expect(wantsTrim(100_000, 1_000_000)).toBeCloseTo(0.1);
    expect(wantsTrim(900_000, 1_000_000)).toBe(0.2);
    expect(wantsTrim(0, 1_000_000)).toBe(0);
    expect(wantsTrim(100_000, 0)).toBe(0);
  });
});

describe("trimmedTarget", () => {
  it("trims the amount and rounds it up to a whole unit, leaving the rest as it was", () => {
    const target = { kind: "SET_ASIDE" as const, cadence: "MONTHLY" as const, amount: 333_000, dueDate: null, weekday: null, dueDay: null };
    expect(trimmedTarget(target, 0.15)).toEqual({ ...target, amount: 284_000 });
    expect(trimmedTarget(target, 0)).toBe(target);
  });
});
