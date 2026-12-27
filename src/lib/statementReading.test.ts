import {
  cardsForSpending,
  cardsReadyToOpen,
  heuristicMapping,
  initialCardDrafts,
  readStatementRows,
  statementSpan,
  type CardDraft,
} from "./statementReading";
import type { FoundCard } from "./statementCards";

// Made-up rows: no real statement goes in this public repo (#336).
const TABLE = [
  ["Bank export", "", "", ""],
  ["Date", "Description", "Debit", "Credit"],
  ["03/06/2026", "ISRACARD 1234", "1,500.00", ""],
  ["15/06/2026", "Salary", "", "12,000.00"],
  ["not a date", "Broken row", "1.00", ""],
];

describe("heuristicMapping", () => {
  it("guesses File Import's columns from header names, split amounts included", () => {
    expect(heuristicMapping(TABLE[1])).toEqual({
      date: 0,
      payee: 1,
      memo: null,
      amountMode: "split",
      amount: null,
      inflow: 3,
      outflow: 2,
    });
  });
});

describe("readStatementRows", () => {
  it("reads the rows under the header with File Import's parsing, leaving out rows that don't parse", () => {
    const rows = readStatementRows(TABLE, {
      headerRowIndex: 1,
      mapping: heuristicMapping(TABLE[1]),
      dateOrder: "DMY",
    });
    expect(rows).toEqual([
      { date: "2026-06-03", payeeName: "ISRACARD 1234", memo: "", amount: -1_500_000 },
      { date: "2026-06-15", payeeName: "Salary", memo: "", amount: 12_000_000 },
    ]);
  });
});

describe("statementSpan", () => {
  it("gives the first and last dates, in any row order", () => {
    expect(
      statementSpan([
        { date: "2026-08-01", payeeName: "", memo: "", amount: 0 },
        { date: "2026-06-01", payeeName: "", memo: "", amount: 0 },
      ]),
    ).toEqual({ first: "2026-06-01", last: "2026-08-01" });
    expect(statementSpan([])).toBeNull();
  });
});

const found: FoundCard = {
  key: "isracard:1234",
  issuer: "isracard",
  lastDigits: "1234",
  charges: 3,
  total: 4_500_000,
  monthlyAverage: 1_500_000,
  lastChargeDate: "2026-08-02",
};

describe("initialCardDrafts", () => {
  it("names each card in the reader's language and leaves an existing account's name unticked", () => {
    expect(initialCardDrafts([found], "he", [])).toEqual([
      { key: "isracard:1234", found, included: true, name: "ישראכרט 1234", owed: "" },
    ]);
    expect(initialCardDrafts([found], "en", ["Isracard 1234"])[0].included).toBe(false);
  });
});

describe("cardsReadyToOpen", () => {
  const draft = (change: Partial<CardDraft>): CardDraft => ({
    key: "k",
    found: null,
    included: true,
    name: "Card",
    owed: "",
    ...change,
  });

  it("keeps ticked, named, new cards, with owed as a number", () => {
    expect(
      cardsReadyToOpen(
        [
          draft({ name: " Max 5555 ", owed: "120.5" }),
          draft({ name: "Unticked", included: false }),
          draft({ name: "  " }),
          draft({ name: "Isracard 1234" }),
          draft({ name: "No amount", owed: "" }),
        ],
        ["isracard 1234"],
      ),
    ).toEqual([
      { name: "Max 5555", owed: 120.5 },
      { name: "No amount", owed: 0 },
    ]);
  });
});

describe("readStatementRows with flipSign", () => {
  it("reads a card statement's plain positive purchases as money out", () => {
    const table = [
      ["Date", "Merchant", "Amount"],
      ["2026-06-05", "Shufersal", "300.00"],
      ["2026-06-09", "Shufersal", "-60.00"],
    ];
    const rows = readStatementRows(table, { headerRowIndex: 0, mapping: heuristicMapping(table[0]), dateOrder: "auto" }, true);
    expect(rows.map((r) => r.amount)).toEqual([-300_000, 60_000]);
  });
});

describe("cardsForSpending", () => {
  const draft = (change: Partial<CardDraft>): CardDraft => ({ key: "k", found: null, included: true, name: "Card", owed: "", ...change });

  it("keeps ticked named cards and cards the Budget already has, not unticked ones", () => {
    expect(
      cardsForSpending(
        [
          draft({ key: "a", name: " Max " }),
          draft({ key: "b", name: "Cal", included: false }),
          draft({ key: "c", name: "Unticked", included: false }),
          draft({ key: "d", name: "  " }),
        ],
        ["cal"],
      ),
    ).toEqual([
      { key: "a", name: "Max" },
      { key: "b", name: "Cal" },
    ]);
  });
});
