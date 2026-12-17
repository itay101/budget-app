import { writeImportRows, type ImportRow } from "./importRows";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";
import { recordAuditEntries } from "@/lib/audit";

jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  findOrCreatePayee: jest.fn((_tx, _budgetId, name: string) => Promise.resolve(`payee:${name}`)),
}));
jest.mock("@/lib/audit", () => ({
  ...jest.requireActual("@/lib/audit"),
  recordAuditEntries: jest.fn(),
}));

type Rule = { payeeId: string; kind: string; text: string; createdAt: Date };

function fakeTx(candidates: { id: string; date: string; amount: number }[], updateCount = 1, rules: Rule[] = []) {
  return {
    payeeRenameRule: { findMany: jest.fn(() => Promise.resolve(rules)) },
    transaction: {
      findMany: jest.fn(() =>
        Promise.resolve(
          candidates.map((c) => ({
            ...c,
            date: new Date(`${c.date}T00:00:00Z`),
            approved: true,
            createdAt: new Date("2026-12-01T00:00:00Z"),
          })),
        ),
      ),
      updateMany: jest.fn(() => Promise.resolve({ count: updateCount })),
      create: jest.fn(({ data }) => Promise.resolve({ id: `new-${data.amount}`, ...data })),
    },
  };
}

const coffee: ImportRow = { date: "2026-12-10", payeeName: "COFFEE SHOP 12", memo: "card 1234", amount: -4.5 };
const salary: ImportRow = { date: "2026-12-11", payeeName: "ACME PAYROLL", memo: "", amount: 1000 };

async function run(tx: ReturnType<typeof fakeTx>, rows: ImportRow[]) {
  await writeImportRows(tx as never, { accountId: "checking", budgetId: "b1", actorId: "u1", rows });
}

beforeEach(() => jest.clearAllMocks());

describe("writeImportRows (#272 / ADR 0019)", () => {
  it("only reads eligible candidates in the widened date range", async () => {
    const tx = fakeTx([]);
    await run(tx, [coffee, salary]);
    expect(tx.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          accountId: "checking",
          parentTransactionId: null,
          cleared: "UNCLEARED",
          importedDate: null,
          matchedAt: null,
          date: { gte: new Date("2026-11-30T00:00:00Z"), lte: new Date("2026-12-21T00:00:00Z") },
        },
      }),
    );
  });

  it("merges a matched row into the entered one, without a new row or balance change", async () => {
    const tx = fakeTx([{ id: "entered", date: "2026-12-08", amount: -4_500 }]);
    await run(tx, [coffee]);

    expect(tx.transaction.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "entered", cleared: "UNCLEARED", matchedAt: null }),
      data: expect.objectContaining({
        cleared: "CLEARED",
        approved: false,
        importedDate: new Date("2026-12-10"),
        importedPayeeName: "COFFEE SHOP 12",
        importedMemo: "card 1234",
        importedAmount: -4_500,
        matchedAt: expect.any(Date),
      }),
    });
    // The entered row keeps its own date, payee, category and memo.
    const data = (tx.transaction.updateMany.mock.calls[0] as unknown as [{ data: object }])[0].data;
    expect(data).not.toHaveProperty("date");
    expect(data).not.toHaveProperty("payeeId");
    expect(data).not.toHaveProperty("memo");
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(applyBalanceDelta).not.toHaveBeenCalled();
    expect(recordAuditEntries).toHaveBeenCalledWith(tx, [
      expect.objectContaining({ entityId: "entered", action: "updated" }),
    ]);
  });

  it("creates an unmatched row Cleared and Unapproved, keeping the file's values", async () => {
    const tx = fakeTx([]);
    await run(tx, [salary]);

    expect(tx.transaction.create).toHaveBeenCalledWith({
      data: {
        accountId: "checking",
        payeeId: "payee:ACME PAYROLL",
        date: new Date("2026-12-11"),
        amount: 1_000_000,
        memo: null,
        cleared: "CLEARED",
        approved: false,
        importedDate: new Date("2026-12-11"),
        importedPayeeName: "ACME PAYROLL",
        importedMemo: null,
        importedAmount: 1_000_000,
      },
    });
    expect(applyBalanceDelta).toHaveBeenCalledWith(tx, "checking", 1_000_000);
  });

  it("creates the row instead when the candidate was taken in the meantime", async () => {
    const tx = fakeTx([{ id: "entered", date: "2026-12-10", amount: -4_500 }], 0);
    await run(tx, [coffee]);

    expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    expect(applyBalanceDelta).toHaveBeenCalledWith(tx, "checking", -4_500);
  });

  it("looks each payee name up once per import", async () => {
    const tx = fakeTx([]);
    await run(tx, [coffee, { ...coffee, date: "2026-12-12" }, salary]);
    expect(findOrCreatePayee).toHaveBeenCalledTimes(2);
    // ADR 0020: a bank's name reuses a Hidden Payee without un-hiding it.
    expect(findOrCreatePayee).toHaveBeenCalledWith(tx, expect.any(String), "ACME PAYROLL", expect.any(String), {
      unhide: false,
    });
    expect(applyBalanceDelta).toHaveBeenCalledWith(tx, "checking", 1_000_000 - 9_000);
  });

  it("gives a new row the payee a Payee Rename Rule picks (#276 / ADR 0021)", async () => {
    const tx = fakeTx([], 1, [
      { payeeId: "coffee-place", kind: "STARTS_WITH", text: "coffee shop", createdAt: new Date("2026-12-01") },
    ]);
    await run(tx, [coffee, salary]);

    expect(tx.payeeRenameRule.findMany).toHaveBeenCalledTimes(1);
    expect(tx.payeeRenameRule.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { budgetId: "b1" } }));
    expect(tx.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ payeeId: "coffee-place", importedPayeeName: "COFFEE SHOP 12" }),
    });
    // The rule's payee is used as it is: no payee is made from the bank's text.
    expect(findOrCreatePayee).toHaveBeenCalledTimes(1);
    expect(findOrCreatePayee).toHaveBeenCalledWith(tx, "b1", "ACME PAYROLL", "u1", { unhide: false });
  });

  it("leaves a matched row's payee alone even when a rule matches its bank text", async () => {
    const tx = fakeTx([{ id: "entered", date: "2026-12-10", amount: -4_500 }], 1, [
      { payeeId: "coffee-place", kind: "CONTAINS", text: "coffee", createdAt: new Date("2026-12-01") },
    ]);
    await run(tx, [coffee]);

    const data = (tx.transaction.updateMany.mock.calls[0] as unknown as [{ data: object }])[0].data;
    expect(data).not.toHaveProperty("payeeId");
    expect(tx.transaction.create).not.toHaveBeenCalled();
  });
});
