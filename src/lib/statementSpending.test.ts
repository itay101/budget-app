import { buildSpending, spendingByGroup, spendingMonths, type PayeeSpend } from "./statementSpending";
import type { StatementRow } from "./statementCards";

// Made-up rows only: no real statement goes in this public repo (#336).
const row = (date: string, payeeName: string, amount: number, memo = ""): StatementRow => ({ date, payeeName, memo, amount });

const bankRows = [
  row("2026-06-02", "ISRACARD", -1_500_000, "1234"),
  row("2026-07-02", "ISRACARD", -1_800_000, "1234"),
  row("2026-06-10", "MAX IT", -900_000),
  row("2026-06-15", "Salary", 12_000_000),
  row("2026-07-20", "Electric Co", -400_000),
  row("2026-08-20", "electric  co", -200_000),
];

describe("buildSpending", () => {
  it("counts a card's purchases instead of its bank charges when its statement was added", () => {
    const spending = buildSpending({
      bankRows,
      cards: [
        { key: "isracard:1234", name: "Isracard 1234", hasStatement: true },
        { key: "max:", name: "Max", hasStatement: false },
      ],
      cardRows: [row("2026-06-05", "Shufersal", -300_000), row("2026-07-20", "Shufersal", 60_000), row("2026-07-09", "Netflix", -50_000)],
    });
    expect(spending).toEqual([
      { key: "card:max:", name: "Max", total: 900_000, count: 1, cardLump: true },
      { key: "electric co", name: "Electric Co", total: 600_000, count: 2, cardLump: false },
      { key: "shufersal", name: "Shufersal", total: 240_000, count: 2, cardLump: false },
      { key: "netflix", name: "Netflix", total: 50_000, count: 1, cardLump: false },
    ]);
  });

  it("leaves out money in on the bank and payees whose refunds cover what was spent", () => {
    const spending = buildSpending({
      bankRows: [row("2026-06-15", "Salary", 12_000_000)],
      cards: [],
      cardRows: [row("2026-06-05", "Shop", -100_000), row("2026-06-09", "Shop", 100_000)],
    });
    expect(spending).toEqual([]);
  });

  it("keeps a card's bank charges as an ordinary payee when the card isn't in the list", () => {
    const [first] = buildSpending({ bankRows: [row("2026-06-02", "ISRACARD", -1_000, "1234")], cards: [], cardRows: [] });
    expect(first).toMatchObject({ key: "isracard", cardLump: false });
  });
});

describe("spendingByGroup", () => {
  const payees: PayeeSpend[] = [
    { key: "a", name: "A", total: 900_000, count: 3, cardLump: false },
    { key: "b", name: "B", total: 300_000, count: 1, cardLump: false },
    { key: "c", name: "C", total: 600_000, count: 1, cardLump: false },
    { key: "d", name: "D", total: 1_000, count: 1, cardLump: false },
  ];

  it("totals each group a month, biggest first, an unsorted payee as Other, without Not spending", () => {
    expect(spendingByGroup(payees, { a: "groceries", c: "notSpending", d: "groceries" }, 3)).toEqual([
      { group: "groceries", total: 901_000, monthlyAverage: 300_333 },
      { group: "other", total: 300_000, monthlyAverage: 100_000 },
    ]);
  });
});

describe("spendingMonths", () => {
  it("is the bank statement's span", () => {
    expect(spendingMonths(bankRows)).toBe(3);
  });
});
