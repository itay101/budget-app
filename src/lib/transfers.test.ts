import {
  TRANSFER_LINK_MATCH_DAYS,
  TRANSFER_PAYEE_PREFIX,
  parseTransferPayeeName,
  transferCategoryError,
  transferCategoryRule,
  transferLinkMatchWindow,
  transferPayeeName,
} from "@/lib/transfers";

describe("transferPayeeName / parseTransferPayeeName", () => {
  it("builds and parses the Transfer: <account> label", () => {
    expect(transferPayeeName("Savings")).toBe(`${TRANSFER_PAYEE_PREFIX}Savings`);
    expect(parseTransferPayeeName("Transfer: Savings")).toBe("Savings");
    expect(parseTransferPayeeName("  Transfer: Checking  ")).toBe("Checking");
  });

  it("returns null for ordinary payee names", () => {
    expect(parseTransferPayeeName("Grocery Store")).toBeNull();
    expect(parseTransferPayeeName("Transfer:")).toBeNull();
    expect(parseTransferPayeeName("")).toBeNull();
  });
});

describe("transferCategoryRule (ADR 0007)", () => {
  it("forbids a category on both sides of an on ↔ on transfer", () => {
    expect(transferCategoryRule(true, true)).toEqual({ from: "none", to: "none" });
  });

  it("requires a category only on the on-budget side of an on ↔ off transfer", () => {
    expect(transferCategoryRule(true, false)).toEqual({ from: "required", to: "none" });
    expect(transferCategoryRule(false, true)).toEqual({ from: "none", to: "required" });
  });

  it("forbids a category on both sides of an off ↔ off transfer", () => {
    expect(transferCategoryRule(false, false)).toEqual({ from: "none", to: "none" });
  });
});

describe("transferCategoryError", () => {
  it("rejects a category when the side allows none", () => {
    expect(transferCategoryError("none", "cat-1")).toBe(
      "This transfer can't have a category",
    );
    expect(transferCategoryError("none", null)).toBeNull();
  });

  it("requires a category on the on-budget side", () => {
    expect(transferCategoryError("required", null)).toBe(
      "Categorize the on-budget side of this transfer",
    );
    expect(transferCategoryError("required", "cat-1")).toBeNull();
  });
});

describe("transferLinkMatchWindow", () => {
  it(`spans ±${TRANSFER_LINK_MATCH_DAYS} days around the transfer date`, () => {
    const date = new Date("2026-11-15T12:00:00.000Z");
    const { gte, lte } = transferLinkMatchWindow(date);
    expect(gte.toISOString().slice(0, 10)).toBe("2026-11-12");
    expect(lte.toISOString().slice(0, 10)).toBe("2026-11-18");
  });
});
