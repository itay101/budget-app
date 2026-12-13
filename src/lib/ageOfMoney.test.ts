import { AGE_OF_MONEY_OUTFLOWS, ageOfMoneyBefore, buildAgeOfMoneyReport, outflowAges } from "@/lib/ageOfMoney";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("outflowAges (#246)", () => {
  it("spends the oldest money first and weights an outflow's age by what it used", () => {
    const ages = outflowAges([
      { date: day("2026-01-01"), amount: 100_000 },
      { date: day("2026-01-11"), amount: 100_000 },
      // Uses all of Jan 1 (30 days old) and half of Jan 11 (20 days old).
      { date: day("2026-01-31"), amount: -150_000 },
      // The other half of Jan 11, 30 days old.
      { date: day("2026-02-10"), amount: -50_000 },
    ]);
    expect(ages.map((a) => a.ageDays)).toEqual([(100_000 * 30 + 50_000 * 20) / 150_000, 30]);
  });

  it("counts money in and out on the same day as 0 days old, whatever order they came in", () => {
    const ages = outflowAges([
      { date: day("2026-03-05"), amount: -20_000 },
      { date: day("2026-03-05"), amount: 20_000 },
    ]);
    expect(ages).toEqual([{ date: day("2026-03-05"), ageDays: 0 }]);
  });

  it("ages only the covered part, and skips an outflow nothing covers", () => {
    const ages = outflowAges([
      { date: day("2026-01-01"), amount: -10_000 },
      { date: day("2026-01-02"), amount: 10_000 },
      { date: day("2026-01-12"), amount: -40_000 },
    ]);
    expect(ages).toEqual([{ date: day("2026-01-12"), ageDays: 10 }]);
  });

  it("counts whole days, ignoring the time of day", () => {
    const ages = outflowAges([
      { date: new Date("2026-01-01T23:00:00Z"), amount: 5_000 },
      { date: new Date("2026-01-03T01:00:00Z"), amount: -5_000 },
    ]);
    expect(ages[0].ageDays).toBe(2);
  });
});

describe("ageOfMoneyBefore", () => {
  const ages = Array.from({ length: AGE_OF_MONEY_OUTFLOWS + 2 }, (_, i) => ({
    date: day(`2026-01-${String(i + 1).padStart(2, "0")}`),
    ageDays: i,
  }));

  it("needs at least ten outflows before the date", () => {
    expect(ageOfMoneyBefore(ages, day("2026-01-10"))).toBeNull();
  });

  it("averages the last ten outflows before the date", () => {
    // Outflows 0–9 are before Jan 11.
    expect(ageOfMoneyBefore(ages, day("2026-01-11"))).toBe(4.5);
    // Outflows 2–11 are before Jan 13.
    expect(ageOfMoneyBefore(ages, day("2026-01-13"))).toBe(6.5);
  });
});

describe("buildAgeOfMoneyReport", () => {
  // Income on Jan 1, then a small outflow every day from Jan 6, so each is a day older than the last.
  const flows = [
    { date: day("2026-01-01"), amount: 1_000_000 },
    ...Array.from({ length: 20 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, 6 + i)),
      amount: -1_000,
    })),
  ];

  it("gives Age of Money at the end of each month, null until there's enough", () => {
    const report = buildAgeOfMoneyReport({ months: ["2025-12", "2026-01", "2026-02"], flows });
    expect(report.ages[0]).toBeNull();
    // The last ten outflows in January are Jan 16–25: 15 to 24 days old.
    expect(report.ages[1]).toBe(19.5);
    expect(report.ages[2]).toBe(19.5);
    expect(report.outflows).toEqual([0, 20, 0]);
    expect(report.startingAge).toBeNull();
    expect(report.currentAge).toBe(19.5);
    expect(report.totalOutflows).toBe(20);
  });

  it("starts the range from the Age of Money just before it", () => {
    const report = buildAgeOfMoneyReport({ months: ["2026-02"], flows });
    expect(report.startingAge).toBe(19.5);
    expect(report.outflows).toEqual([0]);
  });

  it("handles an empty range", () => {
    const report = buildAgeOfMoneyReport({ months: [], flows });
    expect(report).toMatchObject({ ages: [], currentAge: null, startingAge: null, totalOutflows: 0 });
  });
});
