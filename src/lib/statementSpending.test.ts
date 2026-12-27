import { buildSpending, groupSpend, spendingByGroup, spendingMonths, type PayeeSpend } from "./statementSpending";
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
    expect(spending.map(({ key, name, total, count, cardLump }) => ({ key, name, total, count, cardLump }))).toEqual([
      { key: "card:max:", name: "Max", total: 900_000, count: 1, cardLump: true },
      { key: "electric co", name: "Electric Co", total: 600_000, count: 2, cardLump: false },
      { key: "shufersal", name: "Shufersal", total: 240_000, count: 2, cardLump: false },
      { key: "netflix", name: "Netflix", total: 50_000, count: 1, cardLump: false },
    ]);
  });

  it("keeps what each month came to and the biggest charge", () => {
    const [electric] = buildSpending({ bankRows, cards: [], cardRows: [] }).filter((p) => p.key === "electric co");
    expect(electric.byMonth).toEqual({ "2026-07": 400_000, "2026-08": 200_000 });
    expect(electric.largest).toEqual({ date: "2026-07-20", amount: 400_000 });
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

const spend = (key: string, byMonth: Record<string, number>, largest: { date: string; amount: number }): PayeeSpend => ({
  key,
  name: key.toUpperCase(),
  total: Object.values(byMonth).reduce((a, b) => a + b, 0),
  count: Object.keys(byMonth).length,
  cardLump: false,
  byMonth,
  largest,
});

describe("spendingByGroup", () => {
  const payees: PayeeSpend[] = [
    spend("a", { "2026-06": 300_000, "2026-07": 300_000, "2026-08": 300_000 }, { date: "2026-06-01", amount: 300_000 }),
    spend("b", { "2026-06": 300_000 }, { date: "2026-06-02", amount: 300_000 }),
    spend("c", { "2026-07": 600_000 }, { date: "2026-07-02", amount: 600_000 }),
    spend("d", { "2026-08": 1_000 }, { date: "2026-08-03", amount: 1_000 }),
  ];

  it("totals each group a month, biggest first, an unsorted payee as Other, without Not spending", () => {
    expect(spendingByGroup(payees, { a: "groceries", c: "notSpending", d: "groceries" }, 3)).toEqual([
      { group: "groceries", total: 901_000, monthlyAverage: 300_333 },
      { group: "other", total: 300_000, monthlyAverage: 100_000 },
    ]);
  });
});

describe("groupSpend", () => {
  it("adds each group's payees up month by month and keeps the biggest charge", () => {
    const payees = [
      spend("a", { "2026-06": 100_000, "2026-07": 200_000 }, { date: "2026-07-04", amount: 200_000 }),
      spend("b", { "2026-07": 50_000 }, { date: "2026-07-09", amount: 50_000 }),
      spend("c", { "2026-06": 900_000 }, { date: "2026-06-01", amount: 900_000 }),
    ];
    expect(groupSpend(payees, { a: "groceries", b: "groceries", c: "notSpending" })).toEqual([
      {
        group: "groceries",
        total: 350_000,
        byMonth: { "2026-06": 100_000, "2026-07": 250_000 },
        largest: { date: "2026-07-04", amount: 200_000 },
      },
    ]);
  });
});

describe("spendingMonths", () => {
  it("is the bank statement's span", () => {
    expect(spendingMonths(bankRows)).toBe(3);
  });
});
