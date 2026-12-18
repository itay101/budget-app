import {
  blankSplitLine,
  parseSplitLines,
  splitLineAmount,
  splitLineDraftFrom,
  splitLinesError,
  splitLinesFormValue,
  splitRemaining,
} from "@/lib/splitLines";

describe("split line amounts (#244)", () => {
  it("reads inflow as positive and outflow as negative milliunits", () => {
    expect(splitLineAmount({ inflow: "12.34", outflow: "" })).toBe(12_340);
    expect(splitLineAmount({ inflow: "", outflow: "60" })).toBe(-60_000);
    expect(splitLineAmount({ inflow: "", outflow: "" })).toBe(0);
  });

  it("lets inflow win when both are set, like a transaction draft", () => {
    expect(splitLineAmount({ inflow: "5", outflow: "7" })).toBe(5_000);
  });

  it("round-trips a saved line through the editor draft", () => {
    const line = { categoryId: "groceries", transferAccountId: null, memo: "Milk", amount: -60_000 };
    expect(splitLineDraftFrom(line)).toEqual({
      categoryId: "groceries",
      transferAccountId: "",
      memo: "Milk",
      inflow: "",
      outflow: "60.00",
    });
    expect(splitLineDraftFrom({ ...line, amount: 2_500, categoryId: null })).toMatchObject({
      categoryId: "",
      inflow: "2.50",
      outflow: "",
    });
  });
});

describe("splitRemaining (#244)", () => {
  it("is the total minus the lines, exact in milliunits", () => {
    expect(splitRemaining(-100_000, [-60_000, -40_000])).toBe(0);
    expect(splitRemaining(-100_000, [-60_000])).toBe(-40_000);
    // 0.1 + 0.2 never drifts: the amounts are integers.
    expect(splitRemaining(-300, [-100, -200])).toBe(0);
  });

  it("allows lines of mixed signs", () => {
    expect(splitRemaining(-50_000, [-80_000, 30_000])).toBe(0);
  });
});

describe("splitLinesError (#244)", () => {
  it("accepts two or more lines that add up exactly", () => {
    expect(splitLinesError(-100_000, [{ amount: -60_000 }, { amount: -40_000 }])).toBeNull();
  });

  it("needs at least two lines", () => {
    expect(splitLinesError(-100_000, [{ amount: -100_000 }])).toEqual({ key: "splitNeedsTwoLines" });
    expect(splitLinesError(0, [])).toEqual({ key: "splitNeedsTwoLines" });
  });

  it("needs an amount on every line", () => {
    expect(splitLinesError(-100_000, [{ amount: -100_000 }, { amount: 0 }])).toEqual({
      key: "splitLineNeedsAmount",
    });
  });

  it("refuses lines that are off by even one milliunit", () => {
    expect(splitLinesError(-100_000, [{ amount: -60_000 }, { amount: -39_999 }])).toEqual({
      key: "splitLinesMustAddUp",
    });
  });
});

describe("the lines form field (#244)", () => {
  it("sends decimal amounts and reads them back as milliunits", () => {
    const value = splitLinesFormValue([
      { ...blankSplitLine(), categoryId: "groceries", memo: " Milk ", outflow: "60.10" },
      { ...blankSplitLine(), transferAccountId: "savings", outflow: "39.90" },
    ]);
    expect(JSON.parse(value)).toEqual([
      { categoryId: "groceries", transferAccountId: "", memo: " Milk ", amount: -60.1 },
      { categoryId: "", transferAccountId: "savings", memo: "", amount: -39.9 },
    ]);
    expect(parseSplitLines(value)).toEqual([
      { categoryId: "groceries", transferAccountId: null, memo: "Milk", amount: -60_100 },
      { categoryId: null, transferAccountId: "savings", memo: null, amount: -39_900 },
    ]);
  });

  it("refuses anything that isn't a JSON array", () => {
    expect(() => parseSplitLines("not json")).toThrow("Invalid split lines");
    expect(() => parseSplitLines('{"a":1}')).toThrow("Invalid split lines");
  });
});
