import { cardPaymentSide, suggestedCardPayment } from "./cardPaymentAmount";

describe("suggestedCardPayment (ADR 0047)", () => {
  it("is the Payment Category's Available", () => {
    expect(suggestedCardPayment(300_000, -500_000)).toBe(300_000);
  });

  it("is never more than the cleared balance the card owes", () => {
    expect(suggestedCardPayment(700_000, -500_000)).toBe(500_000);
  });

  it("is zero for a card in credit or a negative Available", () => {
    expect(suggestedCardPayment(100_000, 20_000)).toBe(0);
    expect(suggestedCardPayment(-50_000, -500_000)).toBe(0);
  });
});

describe("cardPaymentSide", () => {
  const card = { id: "visa", onBudget: true, debt: true };
  const checking = { id: "checking", onBudget: true, debt: false };

  it("arrives as an inflow in the card's register and leaves a cash register as an outflow", () => {
    expect(cardPaymentSide(card, checking)).toEqual({ cardId: "visa", direction: "inflow" });
    expect(cardPaymentSide(checking, card)).toEqual({ cardId: "visa", direction: "outflow" });
  });

  it("isn't a card payment between two cards, two cash accounts, or with an off-budget account", () => {
    expect(cardPaymentSide(card, { ...card, id: "amex" })).toBeNull();
    expect(cardPaymentSide(checking, { ...checking, id: "savings" })).toBeNull();
    expect(cardPaymentSide(checking, { ...card, onBudget: false })).toBeNull();
  });
});
