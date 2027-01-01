import {
  MAX_CARDS_TO_OPEN,
  cardChargeOf,
  cardLastDigits,
  findStatementCards,
  isAccountNameTaken,
  matchCardIssuer,
  parseBankToOpen,
  parseCardsToOpen,
  splitNewCards,
  statementMonthCount,
  suggestedCardName,
  type StatementRow,
} from "./statementCards";

// Made-up rows: no real statement, sample or excerpt goes in this public repo (#336).
const row = (date: string, payeeName: string, amount: number, memo = ""): StatementRow => ({
  date,
  payeeName,
  memo,
  amount,
});

describe("matchCardIssuer", () => {
  it.each([
    ["ישראכרט", "isracard"],
    ["ISRACARD LTD", "isracard"],
    ["כאל-חיוב", "cal"],
    ["ויזה כאל", "cal"],
    ["כרטיסי אשראי לישראל", "cal"],
    ["מקס איט פיננסים", "max"],
    ["לאומי קארד", "max"],
    ["אמריקן אקספרס", "amex"],
    ["AMEX", "amex"],
    ["דיינרס", "diners"],
    ["חיוב כרטיס אשראי", "generic"],
    ["Credit card payment", "generic"],
  ])("reads %s as %s", (text, issuer) => {
    expect(matchCardIssuer(text)).toBe(issuer);
  });

  it("prefers the named issuer over the generic card wording", () => {
    expect(matchCardIssuer("ישראכרט - כרטיס אשראי")).toBe("isracard");
  });

  it("doesn't read a Hebrew word that only contains a short issuer name", () => {
    expect(matchCardIssuer("מכאלה")).toBeNull();
    expect(matchCardIssuer("מקסים")).toBeNull();
  });

  it("leaves ordinary payees alone", () => {
    expect(matchCardIssuer("שופרסל")).toBeNull();
    expect(matchCardIssuer("Salary")).toBeNull();
    expect(matchCardIssuer("Calendar app")).toBeNull();
  });
});

describe("cardLastDigits", () => {
  it("takes the last four-digit run", () => {
    expect(cardLastDigits("ישראכרט 1234")).toBe("1234");
    expect(cardLastDigits("CAL *5678 ref 9012")).toBe("9012");
  });

  it("skips years and longer numbers", () => {
    expect(cardLastDigits("חיוב 12/2026")).toBeNull();
    expect(cardLastDigits("ref 123456")).toBeNull();
    expect(cardLastDigits("ישראכרט 4321 11/2026")).toBe("4321");
  });
});

describe("statementMonthCount", () => {
  it("counts calendar months from the first row to the last, both included", () => {
    expect(statementMonthCount([row("2026-06-03", "a", -1), row("2026-11-28", "b", -1)])).toBe(6);
    expect(statementMonthCount([row("2025-12-31", "a", -1), row("2026-01-01", "b", -1)])).toBe(2);
  });

  it("is at least one", () => {
    expect(statementMonthCount([])).toBe(1);
    expect(statementMonthCount([row("2026-06-03", "a", -1)])).toBe(1);
  });
});

describe("findStatementCards", () => {
  const rows = [
    row("2026-06-02", "ישראכרט", -1_500_000, "1234"),
    row("2026-07-02", "ישראכרט", -1_800_000, "1234"),
    row("2026-08-02", "ישראכרט", -1_200_000, "1234"),
    row("2026-07-10", "ישראכרט", -300_000, "8765"),
    row("2026-06-10", "מקס איט פיננסים", -2_000_000),
    row("2026-08-10", "מקס איט פיננסים", -2_200_000),
    row("2026-06-15", "Salary", 15_000_000),
    row("2026-07-20", "ישראכרט", 50_000, "1234"),
    row("2026-08-20", "שופרסל", -400_000),
  ];

  it("groups charges per issuer and card digits, biggest monthly average first", () => {
    const cards = findStatementCards(rows);
    expect(cards.map((c) => c.key)).toEqual(["isracard:1234", "max:", "isracard:8765"]);
  });

  it("totals only money out, spread over the months the statement covers", () => {
    const isracard = findStatementCards(rows).find((c) => c.key === "isracard:1234")!;
    expect(isracard).toEqual({
      key: "isracard:1234",
      issuer: "isracard",
      lastDigits: "1234",
      charges: 3,
      total: 4_500_000,
      monthlyAverage: 1_500_000,
      lastChargeDate: "2026-08-02",
    });
  });

  it("finds nothing in a statement with no card payments", () => {
    expect(findStatementCards([row("2026-06-15", "Salary", 15_000_000), row("2026-06-16", "Rent", -5_000_000)])).toEqual([]);
  });

  it("rounds the monthly average to whole milliunits", () => {
    const [card] = findStatementCards([
      row("2026-06-01", "AMEX", -1_000),
      row("2026-08-01", "Rent", -1),
    ]);
    expect(card.monthlyAverage).toBe(333);
  });
});

describe("suggestedCardName", () => {
  it("names the card in the reader's language, with its digits when known", () => {
    expect(suggestedCardName({ issuer: "isracard", lastDigits: "1234" }, "en")).toBe("Isracard - 1234");
    expect(suggestedCardName({ issuer: "isracard", lastDigits: "1234" }, "he")).toBe("ישראכרט - 1234");
    expect(suggestedCardName({ issuer: "cal", lastDigits: "2731" }, "en")).toBe("Cal - 2731");
    expect(suggestedCardName({ issuer: "generic", lastDigits: null }, "en")).toBe("Credit card");
  });
});

describe("isAccountNameTaken", () => {
  it("matches ignoring case and extra spaces", () => {
    expect(isAccountNameTaken(" isracard  1234 ", ["Isracard 1234"])).toBe(true);
    expect(isAccountNameTaken("Isracard 8765", ["Isracard 1234"])).toBe(false);
  });

  it("never treats a blank name as taken", () => {
    expect(isAccountNameTaken("  ", [""])).toBe(false);
  });
});

describe("parseCardsToOpen", () => {
  it("reads names and owed amounts, as negative balances in milliunits", () => {
    expect(parseCardsToOpen(JSON.stringify([{ name: " Isracard 1234 ", owed: 900.5 }, { name: "Max", owed: -20 }]))).toEqual([
      { name: "Isracard 1234", balance: -900_500 },
      { name: "Max", balance: -20_000 },
    ]);
  });

  it("refuses an empty, oversized or malformed list", () => {
    expect(parseCardsToOpen("not json")).toBeNull();
    expect(parseCardsToOpen("[]")).toBeNull();
    expect(parseCardsToOpen(JSON.stringify({ name: "x", owed: 1 }))).toBeNull();
    expect(parseCardsToOpen(JSON.stringify([{ name: "  ", owed: 1 }]))).toBeNull();
    expect(parseCardsToOpen(JSON.stringify([{ name: "x", owed: "lots" }]))).toBeNull();
    expect(parseCardsToOpen(JSON.stringify([{ name: "x".repeat(101), owed: 1 }]))).toBeNull();
    const tooMany = Array.from({ length: MAX_CARDS_TO_OPEN + 1 }, (_, i) => ({ name: `Card ${i}`, owed: 0 }));
    expect(parseCardsToOpen(JSON.stringify(tooMany))).toBeNull();
  });
});

describe("splitNewCards", () => {
  it("skips a name the Budget or an earlier card already has", () => {
    const cards = [
      { name: "Isracard 1234", balance: -1 },
      { name: "Max", balance: -2 },
      { name: "max", balance: -3 },
    ];
    expect(splitNewCards(cards, ["ISRACARD 1234"])).toEqual({
      toOpen: [{ name: "Max", balance: -2 }],
      skipped: ["Isracard 1234", "max"],
    });
  });
});

describe("cardChargeOf", () => {
  it("gives the card a bank row charges, keyed like findStatementCards", () => {
    expect(cardChargeOf({ payeeName: "ישראכרט", memo: "1234" })).toEqual({ key: "isracard:1234", issuer: "isracard", lastDigits: "1234" });
    expect(cardChargeOf({ payeeName: "Salary", memo: "" })).toBeNull();
  });

  it("finds the digits in the row's other text cells too", () => {
    expect(cardChargeOf({ payeeName: "כאל", memo: "", details: "חיוב כרטיס 2731" })).toEqual({
      key: "cal:2731",
      issuer: "cal",
      lastDigits: "2731",
    });
  });
});

describe("parseBankToOpen", () => {
  it("reads the name and today's balance in milliunits, keeping an overdraft's sign", () => {
    expect(parseBankToOpen(JSON.stringify({ name: " Checking ", balance: 1234.5 }))).toEqual({
      name: "Checking",
      balance: 1_234_500,
    });
    expect(parseBankToOpen(JSON.stringify({ name: "עו״ש", balance: -250 }))).toEqual({ name: "עו״ש", balance: -250_000 });
  });

  it("refuses a missing name, a missing number or malformed JSON", () => {
    expect(parseBankToOpen("not json")).toBeNull();
    expect(parseBankToOpen("null")).toBeNull();
    expect(parseBankToOpen(JSON.stringify({ name: "  ", balance: 1 }))).toBeNull();
    expect(parseBankToOpen(JSON.stringify({ name: "Checking", balance: "lots" }))).toBeNull();
    expect(parseBankToOpen(JSON.stringify({ name: "x".repeat(101), balance: 1 }))).toBeNull();
  });
});
