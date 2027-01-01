import { cardBalanceNeed, cardOwed } from "./cardPayments";

describe("cardOwed", () => {
  it("is the negative part of the card's balance", () => {
    expect(cardOwed(-47_905_310)).toBe(47_905_310);
    expect(cardOwed(0)).toBe(0);
    expect(cardOwed(12_000)).toBe(0);
  });
});

describe("cardBalanceNeed", () => {
  it("needs the whole debt when nothing is set aside, as a card opened with a starting balance", () => {
    expect(cardBalanceNeed({ owed: 9_425_090, available: 0, assigned: 0 })).toEqual({
      ask: 9_425_090,
      needed: 9_425_090,
      goal: { have: 0, amount: 9_425_090 },
    });
  });

  it("needs only what the card owes beyond funded spending already moved in", () => {
    // $100 of debt from before, $40 of funded spending this month moved into the category.
    expect(cardBalanceNeed({ owed: 140_000, available: 40_000, assigned: 0 })).toEqual({
      ask: 100_000,
      needed: 100_000,
      goal: { have: 40_000, amount: 140_000 },
    });
  });

  it("counts this month's assignment toward the debt", () => {
    expect(cardBalanceNeed({ owed: 140_000, available: 100_000, assigned: 60_000 })).toEqual({
      ask: 100_000,
      needed: 40_000,
      goal: { have: 100_000, amount: 140_000 },
    });
  });

  it("needs nothing once Available covers the card", () => {
    expect(cardBalanceNeed({ owed: 50_000, available: 70_000, assigned: 0 })?.needed).toBe(0);
  });

  it("is null when the card owes nothing", () => {
    expect(cardBalanceNeed({ owed: 0, available: 20_000, assigned: 0 })).toBeNull();
  });

  it("counts a negative Available as nothing set aside in the goal", () => {
    expect(cardBalanceNeed({ owed: 30_000, available: -10_000, assigned: 0 })).toEqual({
      ask: 40_000,
      needed: 40_000,
      goal: { have: 0, amount: 30_000 },
    });
  });
});
