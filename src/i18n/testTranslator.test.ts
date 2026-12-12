import { testTranslator } from "./testTranslator";

// The Jest stand-in for next-intl's ICU formatter (#199): it has to word
// the English messages exactly as the app does, or component tests would
// pass on text the app never shows.
describe("testTranslator", () => {
  const t = testTranslator("budget");

  it("fills plain arguments", () => {
    expect(t("moveMoney.dialogLabel", { category: "Rent" })).toBe("Move money for Rent");
  });

  it("picks a plural branch, preferring an exact =N match, and formats #", () => {
    expect(t("deleteCategory.moveTo", { count: 1 })).toBe("Move 1 transaction and assignments to…");
    expect(t("deleteCategory.moveTo", { count: 1200 })).toBe("Move 1,200 transactions and assignments to…");
    expect(t("uncategorized.nudge", { count: 1 })).toBe("1 needs a category");
    expect(t("uncategorized.nudge", { count: 0 })).toBe("0 need a category");
  });

  it("words ordinals with selectordinal", () => {
    const target = testTranslator("budget.target");
    expect([1, 2, 3, 4, 11, 22].map((day) => target("due.byDay", { day }))).toEqual([
      "by the 1st",
      "by the 2nd",
      "by the 3rd",
      "by the 4th",
      "by the 11th",
      "by the 22nd",
    ]);
  });

  it("picks a select branch, falling back to other", () => {
    const target = testTranslator("budget.target");
    expect(target("describe.monthly", { kind: "setAside", amount: "$5" })).toBe("Set aside $5 each month");
    expect(target("describe.monthly", { kind: "refill", amount: "$5" })).toBe("Refill up to $5 each month");
  });

  it("throws on a missing value or message", () => {
    expect(() => t("moveMoney.dialogLabel")).toThrow('Missing value for "category"');
    expect(() => t("nope")).toThrow('Missing message "budget.nope"');
    expect(() => t("moveMoney")).toThrow("is not a message");
  });
});
