import { effectiveExpectedIncome, parseExpectedIncomeInput } from "./expectedIncome";

// Budget Months are UTC firsts-of-month; Jest's TZ=Asia/Jerusalem would
// expose any local-time month math.
const utc = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1));

describe("effectiveExpectedIncome (ADR 0016)", () => {
  const rows = [
    { startMonth: utc(2026, 3), amount: 1_000_000 },
    { startMonth: utc(2026, 6), amount: 1_200_000 },
    { startMonth: utc(2026, 9), amount: null },
    { startMonth: utc(2026, 11), amount: 900_000 },
  ];

  it("is null before the first row", () => {
    expect(effectiveExpectedIncome(rows, utc(2026, 2))).toBeNull();
    expect(effectiveExpectedIncome([], utc(2026, 2))).toBeNull();
  });

  it("uses the latest row starting on or before the month, whatever the rows' order", () => {
    expect(effectiveExpectedIncome(rows, utc(2026, 3))).toBe(1_000_000);
    expect(effectiveExpectedIncome(rows, utc(2026, 5))).toBe(1_000_000);
    expect(effectiveExpectedIncome([...rows].reverse(), utc(2026, 7))).toBe(1_200_000);
  });

  it("is null from a clearing row until a later row sets it again", () => {
    expect(effectiveExpectedIncome(rows, utc(2026, 9))).toBeNull();
    expect(effectiveExpectedIncome(rows, utc(2026, 10))).toBeNull();
    expect(effectiveExpectedIncome(rows, utc(2026, 12))).toBe(900_000);
  });

  it("keeps a set figure of 0 rather than treating it as unset", () => {
    expect(effectiveExpectedIncome([{ startMonth: utc(2026, 1), amount: 0 }], utc(2026, 4))).toBe(0);
  });
});

describe("parseExpectedIncomeInput", () => {
  it("turns an amount into milliunits", () => {
    expect(parseExpectedIncomeInput("4500")).toBe(4_500_000);
    expect(parseExpectedIncomeInput(" 1234.56 ")).toBe(1_234_560);
    expect(parseExpectedIncomeInput("0")).toBe(0);
  });

  it("reads an empty field as clearing it", () => {
    expect(parseExpectedIncomeInput("")).toBeNull();
    expect(parseExpectedIncomeInput("   ")).toBeNull();
  });

  it("rejects negative and non-numeric amounts", () => {
    expect(() => parseExpectedIncomeInput("-5")).toThrow("Expected Income must be an amount of 0 or more");
    expect(() => parseExpectedIncomeInput("abc")).toThrow();
    expect(() => parseExpectedIncomeInput("Infinity")).toThrow();
  });
});
