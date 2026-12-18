import { ApiError } from "@/lib/api/errors";
import {
  MAX_BULK_TRANSACTIONS,
  readAssignBody,
  readBulkUpdateBody,
  readCreateBody,
  readUpdateBody,
} from "@/lib/api/writeInput";

/** The 400's detail, or fails the test when `run` doesn't throw one. */
function badRequestDetail(run: () => unknown): string {
  try {
    run();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(400);
    return (err as ApiError).detail;
  }
  throw new Error("expected a 400");
}

const newTransaction = { account_id: "acc-1", date: "2026-12-18", amount: -12500 };

describe("readCreateBody", () => {
  it("reads one transaction in YNAB's shape", () => {
    const { bulk, transactions } = readCreateBody({
      transaction: {
        ...newTransaction,
        payee_name: "  Grocer  ",
        category_id: "cat-1",
        memo: "",
        cleared: "cleared",
        approved: true,
        flag_color: "red",
        subtransactions: [],
        import_id: null,
      },
    });
    expect(bulk).toBe(false);
    expect(transactions).toEqual([
      {
        accountId: "acc-1",
        date: new Date("2026-12-18T00:00:00Z"),
        amount: -12500,
        payeeName: "Grocer",
        categoryId: "cat-1",
        memo: null,
        cleared: "CLEARED",
        approved: true,
        flag: "RED",
      },
    ]);
  });

  it("reads a list, and a split's lines", () => {
    const { bulk, transactions } = readCreateBody({
      transactions: [
        newTransaction,
        {
          ...newTransaction,
          subtransactions: [
            { amount: -10000, category_id: "cat-1" },
            { amount: -2500, payee_name: "Transfer: Savings", memo: "to savings" },
          ],
        },
      ],
    });
    expect(bulk).toBe(true);
    expect(transactions[1].subtransactions).toEqual([
      { amount: -10000, categoryId: "cat-1", memo: null, payeeName: null },
      { amount: -2500, categoryId: null, memo: "to savings", payeeName: "Transfer: Savings" },
    ]);
  });

  it("needs exactly one of transaction or transactions", () => {
    expect(badRequestDetail(() => readCreateBody({}))).toMatch(/either/);
    expect(
      badRequestDetail(() => readCreateBody({ transaction: newTransaction, transactions: [newTransaction] })),
    ).toMatch(/either/);
    expect(badRequestDetail(() => readCreateBody([]))).toMatch(/must be an object/);
  });

  it("needs the account, date and amount of a new transaction", () => {
    expect(badRequestDetail(() => readCreateBody({ transaction: { date: "2026-12-18", amount: 1 } }))).toBe(
      "transaction.account_id is required",
    );
    expect(
      badRequestDetail(() => readCreateBody({ transactions: [newTransaction, { account_id: "a", amount: 1 }] })),
    ).toBe("transactions[1].date is required");
  });

  it("refuses malformed fields, naming them", () => {
    const create = (extra: Record<string, unknown>) =>
      badRequestDetail(() => readCreateBody({ transaction: { ...newTransaction, ...extra } }));
    expect(create({ amount: 12.5 })).toMatch(/transaction.amount must be a whole number of milliunits/);
    expect(create({ date: "18/12/2026" })).toMatch(/transaction.date must be a date/);
    expect(create({ date: "2026-02-30" })).toMatch(/transaction.date must be a date/);
    expect(create({ cleared: "reconciled" })).toMatch(/reconcile the account in the app/);
    expect(create({ cleared: "yes" })).toMatch(/'cleared' or 'uncleared'/);
    expect(create({ approved: false })).toMatch(/doesn't unapprove/);
    expect(create({ approved: "true" })).toMatch(/approved must be true/);
    expect(create({ flag_color: "pink" })).toMatch(/flag_color must be/);
    expect(create({ memo: "x".repeat(501) })).toMatch(/memo must be at most 500/);
    expect(create({ payee_name: 7 })).toMatch(/payee_name must be text/);
    expect(create({ category_id: "" })).toMatch(/category_id must be an id or null/);
    expect(create({ import_id: "YNAB:-1000:2026-12-18:1" })).toMatch(/import_id isn't supported/);
    expect(create({ subtransactions: {} })).toMatch(/subtransactions must be a list/);
    expect(create({ subtransactions: [{ category_id: "c" }] })).toBe(
      "transaction.subtransactions[0].amount is required",
    );
    expect(create({ subtransactions: [{ amount: 1, payee_id: "p" }] })).toMatch(/payee goes on the transaction/);
    expect(create({ category_id: "c", subtransactions: [{ amount: 1 }, { amount: 2 }] })).toMatch(
      /both a category_id and subtransactions/,
    );
  });

  it("reads a null flag, payee or category as clearing it", () => {
    const [fields] = readCreateBody({
      transaction: { ...newTransaction, flag_color: null, payee_id: null, category_id: null },
    }).transactions;
    expect(fields).toMatchObject({ flag: null, payeeId: null, categoryId: null });
  });

  it("caps a bulk request", () => {
    const transactions = Array.from({ length: MAX_BULK_TRANSACTIONS + 1 }, () => newTransaction);
    expect(badRequestDetail(() => readCreateBody({ transactions }))).toMatch(/at most 100/);
    expect(badRequestDetail(() => readCreateBody({ transactions: [] }))).toMatch(/at least one/);
  });
});

describe("readUpdateBody", () => {
  it("reads only the fields sent", () => {
    expect(readUpdateBody({ transaction: { memo: "lunch", flag_color: "Blue" } })).toEqual({
      memo: "lunch",
      flag: "BLUE",
    });
  });

  it("needs a transaction", () => {
    expect(badRequestDetail(() => readUpdateBody({ memo: "x" }))).toBe("transaction is required");
  });
});

describe("readBulkUpdateBody", () => {
  it("reads each update with its id", () => {
    expect(
      readBulkUpdateBody({
        transactions: [
          { id: "t1", approved: true },
          { id: "t2", category_id: "cat-2" },
        ],
      }),
    ).toEqual([
      { id: "t1", fields: { approved: true } },
      { id: "t2", fields: { categoryId: "cat-2" } },
    ]);
  });

  it("needs an id on each, once", () => {
    expect(badRequestDetail(() => readBulkUpdateBody({ transactions: [{ memo: "x" }] }))).toBe(
      "transactions[0].id is required",
    );
    expect(
      badRequestDetail(() => readBulkUpdateBody({ transactions: [{ id: "t1" }, { id: "t1" }] })),
    ).toMatch(/same id more than once/);
  });
});

describe("readAssignBody", () => {
  it("reads the assigned amount in milliunits", () => {
    expect(readAssignBody({ category: { budgeted: 250000 } })).toBe(250000);
    expect(readAssignBody({ category: { budgeted: 0 } })).toBe(0);
  });

  it("refuses a missing or fractional amount", () => {
    expect(badRequestDetail(() => readAssignBody({ category: {} }))).toBe("category.budgeted is required");
    expect(badRequestDetail(() => readAssignBody({ category: { budgeted: 1.5 } }))).toMatch(/whole number/);
    expect(badRequestDetail(() => readAssignBody({ budgeted: 1 }))).toMatch(/category must be an object/);
  });
});
