import { AVAILABLE_TONE_CLASS, availableTone } from "@/lib/availableTone";

describe("availableTone", () => {
  it("is positive for money left", () => {
    expect(availableTone(1000, 0)).toBe("positive");
  });

  it("is zero for an empty category", () => {
    expect(availableTone(0, 0)).toBe("zero");
  });

  it("is cash for cash overspending", () => {
    expect(availableTone(-5000, 5000, 0)).toBe("cash");
  });

  it("is credit when only credit overspending is behind the negative", () => {
    expect(availableTone(-5000, 0, 5000)).toBe("credit");
  });

  it("treats a negative with both kinds as cash, which is the urgent one", () => {
    expect(availableTone(-8000, 3000, 5000)).toBe("cash");
  });

  it("counts the whole negative as cash when the split is unknown", () => {
    expect(availableTone(-5000, undefined)).toBe("cash");
  });

  it("gives every tone a class, with a tinted chip for all but zero", () => {
    expect(AVAILABLE_TONE_CLASS.positive).toContain("bg-target-funded-bg");
    expect(AVAILABLE_TONE_CLASS.cash).toContain("bg-target-overspent-bg");
    expect(AVAILABLE_TONE_CLASS.credit).toContain("bg-target-credit-bg");
    expect(AVAILABLE_TONE_CLASS.zero).not.toContain("bg-");
  });
});
