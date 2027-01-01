import { ceilDiv, formatInputAmount, formatMilliunitsLtr, milliunitsToInput, numberToMilliunits } from "./money";

describe("ceilDiv", () => {
  it("divides exactly when there's no remainder", () => {
    expect(ceilDiv(1200, 4)).toBe(300);
  });

  it("rounds a remainder up", () => {
    expect(ceilDiv(1000, 3)).toBe(334);
    expect(ceilDiv(1, 1000)).toBe(1);
  });

  it("rounds toward zero for negative amounts, which is still up", () => {
    expect(ceilDiv(-1000, 3)).toBe(-333);
  });

  it("stays exact up to the largest safe integer", () => {
    expect(ceilDiv(Number.MAX_SAFE_INTEGER, 2)).toBe(2 ** 52);
    expect(ceilDiv(3_000_000_000_000_001, 3)).toBe(1_000_000_000_000_001);
  });

  it("rejects a fractional amount or a non-positive divisor", () => {
    expect(() => ceilDiv(1.5, 2)).toThrow(RangeError);
    expect(() => ceilDiv(10, 0)).toThrow(RangeError);
  });
});

describe("formatMilliunitsLtr", () => {
  it("wraps the formatted amount in a left-to-right isolate", () => {
    expect(formatMilliunitsLtr(-150000, "ILS")).toBe("⁦-₪150.00⁩");
  });
});

describe("milliunitsToInput (#301)", () => {
  it("shows two decimals, like the rest of the app", () => {
    expect(milliunitsToInput(124_500)).toBe("124.50");
    expect(milliunitsToInput(60_000)).toBe("60.00");
    expect(milliunitsToInput(12_340)).toBe("12.34");
    expect(milliunitsToInput(0)).toBe("0.00");
  });

  it("keeps a third decimal so saving an untouched amount never rounds it", () => {
    expect(milliunitsToInput(1_005)).toBe("1.005");
    expect(numberToMilliunits(Number(milliunitsToInput(1_005)))).toBe(1_005);
  });
});

describe("formatInputAmount (#402)", () => {
  it("groups thousands and puts the symbol on the left", () => {
    expect(formatInputAmount("9425.09", "ILS")).toBe("₪9,425.09");
    expect(formatInputAmount("1500", "USD")).toBe("$1,500.00");
  });

  it("keeps a minus sign and a third decimal", () => {
    expect(formatInputAmount("-40", "USD")).toBe("-$40.00");
    expect(formatInputAmount("1.234", "USD")).toBe("$1.234");
  });

  it("gives nothing for an empty or unparsable field", () => {
    expect(formatInputAmount("", "USD")).toBe("");
    expect(formatInputAmount("  ", "USD")).toBe("");
    expect(formatInputAmount("abc", "USD")).toBe("");
  });
});
