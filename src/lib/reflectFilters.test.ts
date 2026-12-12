import {
  MAX_REFLECT_MONTHS,
  monthsInRange,
  parseReflectFilters,
  presetMonthRange,
  reflectQuery,
} from "@/lib/reflectFilters";

const month = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1));
const current = month(2026, 12);

describe("presetMonthRange", () => {
  it.each([
    ["this-month", month(2026, 12)],
    ["3m", month(2026, 10)],
    ["6m", month(2026, 7)],
    ["12m", month(2026, 1)],
    ["ytd", month(2026, 1)],
  ] as const)("%s ends at the current month", (preset, from) => {
    expect(presetMonthRange(preset, current)).toEqual({ from, to: current });
  });

  it("year to date in January is just January", () => {
    expect(presetMonthRange("ytd", month(2027, 1))).toEqual({ from: month(2027, 1), to: month(2027, 1) });
  });
});

describe("parseReflectFilters", () => {
  it("defaults to the last 6 months with every account and category", () => {
    expect(parseReflectFilters({}, current)).toEqual({
      from: month(2026, 7),
      to: current,
      preset: "6m",
      accountIds: [],
      categoryIds: [],
    });
  });

  it("falls back to the default for an unknown preset", () => {
    expect(parseReflectFilters({ range: "forever" }, current).preset).toBe("6m");
  });

  it("reads a custom range, swapping it when backwards", () => {
    const filters = parseReflectFilters({ from: "2026-05", to: "2026-02", range: "3m" }, current);
    expect(filters).toMatchObject({ from: month(2026, 2), to: month(2026, 5), preset: null });
  });

  it("ignores a half-filled custom range, as the form sends empty months", () => {
    expect(parseReflectFilters({ from: "2026-05", to: "", range: "12m" }, current)).toMatchObject({
      preset: "12m",
      from: month(2026, 1),
    });
  });

  it("keeps only the last MAX_REFLECT_MONTHS months of a long range", () => {
    const filters = parseReflectFilters({ from: "2000-01", to: "2026-12" }, current);
    expect(monthsInRange(filters.from, filters.to)).toHaveLength(MAX_REFLECT_MONTHS);
    expect(filters.to).toEqual(month(2026, 12));
  });

  it("reads repeated account and category params, dropping blanks and duplicates", () => {
    const filters = parseReflectFilters({ account: ["a", "", "b", "a"], category: "c" }, current);
    expect(filters.accountIds).toEqual(["a", "b"]);
    expect(filters.categoryIds).toEqual(["c"]);
  });
});

describe("monthsInRange", () => {
  it("lists every month inclusive, across a year boundary", () => {
    expect(monthsInRange(month(2026, 11), month(2027, 2))).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("reflectQuery", () => {
  it("writes a preset as range and keeps accounts and categories", () => {
    const filters = parseReflectFilters({ range: "3m", account: ["a", "b"], category: "uncategorized" }, current);
    expect(reflectQuery(filters)).toBe("range=3m&account=a&account=b&category=uncategorized");
  });

  it("writes a custom range as from and to", () => {
    expect(reflectQuery(parseReflectFilters({ from: "2026-01", to: "2026-03" }, current))).toBe(
      "from=2026-01&to=2026-03",
    );
  });

  it("round-trips through parseReflectFilters", () => {
    const filters = parseReflectFilters({ from: "2025-11", to: "2026-02", account: "x", category: "y" }, current);
    const params = Object.fromEntries(new URLSearchParams(reflectQuery(filters)));
    expect(parseReflectFilters(params, current)).toEqual(filters);
  });
});
