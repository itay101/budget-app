import { buildSpendingReport, roundDiv, SPENDING_UNCATEGORIZED_ID } from "@/lib/spendingReport";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const categories = [
  { id: "groceries", name: "Groceries", groupId: "food", groupName: "Food" },
  { id: "dining", name: "Dining out", groupId: "food", groupName: "Food" },
  { id: "rent", name: "Rent", groupId: "home", groupName: "Home" },
  { id: "gym", name: "Gym", groupId: "health", groupName: "Health" },
];
const months = ["2026-10", "2026-11", "2026-12"];

describe("roundDiv", () => {
  it.each([
    [10, 3, 3],
    [11, 3, 4],
    [15, 2, 8],
    [-15, 2, -8],
    [-10, 3, -3],
    [0, 4, 0],
  ])("%i / %i = %i", (value, parts, expected) => {
    expect(roundDiv(value, parts)).toBe(expected);
  });

  it("refuses a non-integer amount or a non-positive divisor", () => {
    expect(() => roundDiv(1.5, 2)).toThrow(RangeError);
    expect(() => roundDiv(10, 0)).toThrow(RangeError);
  });
});

describe("buildSpendingReport", () => {
  it("turns outflows into spending per category, group and month", () => {
    const report = buildSpendingReport({
      categories,
      months,
      rows: [
        { categoryId: "rent", date: day("2026-10-01"), amount: -1_200_000 },
        { categoryId: "rent", date: day("2026-11-01"), amount: -1_200_000 },
        { categoryId: "groceries", date: day("2026-11-03"), amount: -80_500 },
        { categoryId: "groceries", date: day("2026-12-09"), amount: -40_000 },
        { categoryId: "dining", date: day("2026-12-31"), amount: -60_000 },
      ],
    });

    expect(report.monthTotals).toEqual([1_200_000, 1_280_500, 100_000]);
    expect(report.total).toBe(2_580_500);
    expect(report.averagePerMonth).toBe(860_167);
    expect(report.groups.map((g) => [g.id, g.total, g.monthTotals])).toEqual([
      ["home", 2_400_000, [1_200_000, 1_200_000, 0]],
      ["food", 180_500, [0, 80_500, 100_000]],
    ]);
    expect(report.groups[1].categories.map((c) => [c.id, c.total])).toEqual([
      ["groceries", 120_500],
      ["dining", 60_000],
    ]);
  });

  it("nets refunds against spending in the same category", () => {
    const report = buildSpendingReport({
      categories,
      months,
      rows: [
        { categoryId: "groceries", date: day("2026-12-01"), amount: -50_000 },
        { categoryId: "groceries", date: day("2026-12-02"), amount: 20_000 },
      ],
    });
    expect(report.total).toBe(30_000);
  });

  it("keeps a category whose refunds outweigh its spending, as negative spending", () => {
    const report = buildSpendingReport({
      categories,
      months,
      rows: [{ categoryId: "gym", date: day("2026-11-15"), amount: 25_000 }],
    });
    expect(report.groups).toEqual([
      expect.objectContaining({ id: "health", total: -25_000, monthTotals: [0, -25_000, 0] }),
    ]);
  });

  it("drops a category that nets to zero in every month", () => {
    const report = buildSpendingReport({
      categories,
      months,
      rows: [
        { categoryId: "dining", date: day("2026-10-05"), amount: -10_000 },
        { categoryId: "dining", date: day("2026-10-06"), amount: 10_000 },
      ],
    });
    expect(report.groups).toEqual([]);
    expect(report.total).toBe(0);
  });

  it("shows Uncategorized rows as their own group", () => {
    const report = buildSpendingReport({
      categories,
      months,
      rows: [{ categoryId: null, date: day("2026-12-01"), amount: -9_990 }],
    });
    expect(report.groups).toEqual([
      expect.objectContaining({
        id: SPENDING_UNCATEGORIZED_ID,
        name: "Uncategorized",
        categories: [expect.objectContaining({ id: SPENDING_UNCATEGORIZED_ID, total: 9_990 })],
      }),
    ]);
  });

  it("ignores rows outside the months and rows in an unknown category", () => {
    const report = buildSpendingReport({
      categories,
      months,
      rows: [
        { categoryId: "rent", date: day("2026-09-30"), amount: -1_000 },
        { categoryId: "rent", date: day("2027-01-01"), amount: -1_000 },
        { categoryId: "ready-to-assign", date: day("2026-11-01"), amount: 5_000_000 },
      ],
    });
    expect(report.groups).toEqual([]);
  });

  it("averages over every month in range, including months with no spending", () => {
    const report = buildSpendingReport({
      categories,
      months: ["2026-01", "2026-02", "2026-03", "2026-04"],
      rows: [{ categoryId: "rent", date: day("2026-02-01"), amount: -100_000 }],
    });
    expect(report.averagePerMonth).toBe(25_000);
  });

  it("averages to zero for an empty range", () => {
    expect(buildSpendingReport({ categories, months: [], rows: [] }).averagePerMonth).toBe(0);
  });
});
