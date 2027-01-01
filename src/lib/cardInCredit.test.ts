import { inCreditEffects, type CardRow } from "./cardInCredit";

const row = (partial: Partial<CardRow> & Pick<CardRow, "amount" | "kind">): CardRow => ({
  accountId: "visa",
  month: "2027-01",
  lines: partial.kind === "spending" ? [{ categoryId: "food", amount: partial.amount }] : [],
  ...partial,
});

describe("inCreditEffects (ADR 0045)", () => {
  it("leaves a card that owes money alone", () => {
    expect(inCreditEffects([row({ amount: -50_000, kind: "other" }), row({ amount: -20_000, kind: "spending" })])).toEqual({
      cash: [],
      debtInflow: new Map(),
    });
  });

  it("counts spending out of a positive balance as cash, and the rest as card spending", () => {
    const effects = inCreditEffects([row({ amount: 30_000, kind: "payment" }), row({ amount: -50_000, kind: "spending" })]);
    expect(effects.cash).toEqual([{ categoryId: "food", accountId: "visa", month: "2027-01", amount: -30_000 }]);
  });

  it("adds a payment's surplus above zero to Ready to Assign", () => {
    const effects = inCreditEffects([
      row({ amount: -100_000, kind: "other" }),
      row({ amount: 150_000, kind: "payment", month: "2027-02" }),
    ]);
    expect(effects.debtInflow).toEqual(new Map([["2027-02", 50_000]]));
  });

  it("takes back a transfer out of the card's own positive balance, leaving only new debt as an inflow", () => {
    const effects = inCreditEffects([row({ amount: 40_000, kind: "payment" }), row({ amount: -100_000, kind: "advance" })]);
    // +40 surplus, then −40 of the advance came from the card's own money.
    expect(effects.debtInflow).toEqual(new Map());
  });

  it("counts the part of a refund above zero as a cash inflow to its category", () => {
    const effects = inCreditEffects([row({ amount: -10_000, kind: "other" }), row({ amount: 25_000, kind: "spending" })]);
    expect(effects.cash).toEqual([{ categoryId: "food", accountId: "visa", month: "2027-01", amount: 15_000 }]);
  });

  it("splits a split purchase's cash part across its lines", () => {
    const effects = inCreditEffects([
      row({ amount: 10_000, kind: "other" }),
      row({
        amount: -30_000,
        kind: "spending",
        lines: [
          { categoryId: "food", amount: -20_000 },
          { categoryId: "home", amount: -10_000 },
        ],
      }),
    ]);
    expect(effects.cash).toEqual([
      { categoryId: "food", accountId: "visa", month: "2027-01", amount: -6_667 },
      { categoryId: "home", accountId: "visa", month: "2027-01", amount: -3_333 },
    ]);
  });

  it("keeps each card's balance apart", () => {
    const effects = inCreditEffects([
      row({ amount: 20_000, kind: "other", accountId: "amex" }),
      row({ amount: -20_000, kind: "spending" }),
    ]);
    expect(effects.cash).toEqual([]);
  });
});
