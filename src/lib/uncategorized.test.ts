import { budgetEmptyMessage, shouldShowUncategorizedRow } from "./uncategorized";

describe("shouldShowUncategorizedRow", () => {
  it("hides when there are no transactions and Available is zero", () => {
    expect(shouldShowUncategorizedRow({ transactionCount: 0, available: 0 })).toBe(false);
  });

  it("shows when the viewed month has uncategorized transactions, even if they net to zero", () => {
    expect(shouldShowUncategorizedRow({ transactionCount: 2, available: 0 })).toBe(true);
  });

  it("shows when Available is negative with no transactions this month", () => {
    // Cash overspending only exists while the month is still open; once the
    // month rolls, Available resets and Ready to Assign absorbs it. Still,
    // a negative Available in the viewed month keeps the row visible.
    expect(shouldShowUncategorizedRow({ transactionCount: 0, available: -5_000 })).toBe(true);
  });

  it("shows when a positive Available carries over until the inflow is categorized", () => {
    expect(shouldShowUncategorizedRow({ transactionCount: 0, available: 12_000 })).toBe(true);
  });
});

describe("budgetEmptyMessage", () => {
  it("keeps the filter empty copy when Uncategorized is hidden", () => {
    expect(budgetEmptyMessage("No categories match this filter in March 2026.", false)).toBe(
      "No categories match this filter in March 2026.",
    );
  });

  it("suppresses the empty copy while the pinned Uncategorized row is visible", () => {
    expect(budgetEmptyMessage("No categories match this filter in March 2026.", true)).toBeNull();
  });
});