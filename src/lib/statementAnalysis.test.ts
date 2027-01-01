import { MAX_SAVED_PAYEES, parseSavedAnalysis, type SavedAnalysis } from "./statementAnalysis";

// Made-up figures only: no real statement goes in this public repo (#336).
const payee = (key: string) => ({
  key,
  name: key.toUpperCase(),
  total: 900_000,
  count: 3,
  cardLump: false,
  byMonth: { "2026-06": 300_000, "2026-07": 660_000, "2026-08": -60_000 },
  largest: { date: "2026-07-05", amount: 450_000 },
});

const analysis: SavedAnalysis = {
  version: 1,
  step: "goals",
  months: 3,
  payees: [payee("shufersal"), { ...payee("card:max:"), cardLump: true }],
  groups: { shufersal: "groceries" },
  sorted: true,
  goals: [{ id: 0, kind: "other", name: "New bike", amount: "1500", month: "2027-06" }],
};

describe("parseSavedAnalysis", () => {
  it("reads back a saved analysis as it was", () => {
    expect(parseSavedAnalysis(JSON.parse(JSON.stringify(analysis)))).toEqual(analysis);
  });

  it("refuses an unknown version or step, and a month count out of range", () => {
    expect(parseSavedAnalysis({ ...analysis, version: 2 })).toBeNull();
    expect(parseSavedAnalysis({ ...analysis, step: "cards" })).toBeNull();
    expect(parseSavedAnalysis({ ...analysis, months: 0 })).toBeNull();
    expect(parseSavedAnalysis(null)).toBeNull();
  });

  it("refuses a payee with a broken amount, month or date, and too many payees", () => {
    expect(parseSavedAnalysis({ ...analysis, payees: [{ ...payee("a"), total: 1.5 }] })).toBeNull();
    expect(parseSavedAnalysis({ ...analysis, payees: [{ ...payee("a"), byMonth: { June: 1 } }] })).toBeNull();
    expect(parseSavedAnalysis({ ...analysis, payees: [{ ...payee("a"), largest: { date: "July", amount: 1 } }] })).toBeNull();
    const many = Array.from({ length: MAX_SAVED_PAYEES + 1 }, (_, i) => payee(`p${i}`));
    expect(parseSavedAnalysis({ ...analysis, payees: many, groups: {} })).toBeNull();
  });

  it("takes groups only for its own payees and only known groups", () => {
    expect(parseSavedAnalysis({ ...analysis, groups: { someoneElse: "groceries" } })).toBeNull();
    expect(parseSavedAnalysis({ ...analysis, groups: { shufersal: "lottery" } })).toBeNull();
  });

  it("refuses an unknown goal kind and more goals than the step takes", () => {
    const goal = analysis.goals[0];
    expect(parseSavedAnalysis({ ...analysis, goals: [{ ...goal, kind: "yacht" }] })).toBeNull();
    expect(parseSavedAnalysis({ ...analysis, goals: Array.from({ length: 6 }, (_, id) => ({ ...goal, id })) })).toBeNull();
  });

  it("keeps the mark that its plan was applied, and only a true one", () => {
    expect(parseSavedAnalysis({ ...analysis, applied: true })).toEqual({ ...analysis, applied: true });
    expect(parseSavedAnalysis({ ...analysis, applied: "yes" })).toEqual(analysis);
  });

  it("keeps the bank account's income and spending, and drops broken ones", () => {
    const cashFlow = { income: 4_000_000, spending: 1_500_000 };
    expect(parseSavedAnalysis({ ...analysis, cashFlow })).toEqual({ ...analysis, cashFlow });
    expect(parseSavedAnalysis({ ...analysis, cashFlow: { income: -1, spending: 1 } })).toEqual(analysis);
    expect(parseSavedAnalysis({ ...analysis, cashFlow: "lots" })).toEqual(analysis);
  });
});
