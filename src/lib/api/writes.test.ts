import type { Budget, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, notFound, writeError } from "@/lib/api/errors";
import {
  findMonthCategory,
  loadPlanMonth,
  loadTransactions,
  requireInPlan,
  resolvePlan,
} from "@/lib/api/planData";
import { readCreateBody, readUpdateBody } from "@/lib/api/writeInput";
import {
  assignToCategory,
  createTransactions,
  deleteTransaction,
  updateTransactions,
} from "@/lib/api/writes";
import { UserError } from "@/lib/userError";
import {
  approveTransactionsAs,
  createTransactionAs,
  deleteTransactionAs,
  setTransactionsClearedAs,
  setTransactionsFlagAs,
  updateTransactionAs,
} from "@/app/(app)/accounts/transactionWrites";
import { saveSplitTransactionAs } from "@/app/(app)/accounts/splitWrites";
import { setAssignedAs } from "@/app/(app)/budget/assignWrites";

jest.mock("@/lib/prisma", () => ({
  prisma: { payee: { findFirst: jest.fn() }, account: { findFirst: jest.fn() } },
}));
jest.mock("@/lib/api/planData", () => ({
  findMonthCategory: jest.fn(),
  loadPlanMonth: jest.fn(),
  loadTransactions: jest.fn(),
  requireInPlan: jest.fn(),
  resolvePlan: jest.fn(),
}));
jest.mock("@/app/(app)/accounts/transactionWrites", () => ({
  approveTransactionsAs: jest.fn(),
  createTransactionAs: jest.fn(),
  deleteTransactionAs: jest.fn(),
  setTransactionsClearedAs: jest.fn(),
  setTransactionsFlagAs: jest.fn(),
  updateTransactionAs: jest.fn(),
}));
jest.mock("@/app/(app)/accounts/splitWrites", () => ({ saveSplitTransactionAs: jest.fn() }));
jest.mock("@/app/(app)/budget/assignWrites", () => ({ setAssignedAs: jest.fn() }));

const user = { id: "user-1" } as User;
const plan = { id: "plan-1" } as Budget;
const date = "2026-12-18";

function create(transaction: Record<string, unknown>) {
  return readCreateBody({ transaction: { account_id: "acc-1", date, amount: -12500, ...transaction } })
    .transactions;
}

/** The transaction as the API reads it back. */
const current = {
  id: "t1",
  date: "2026-12-01",
  amount: -9000,
  memo: "old memo",
  cleared: "uncleared",
  account_id: "acc-1",
  payee_name: "Grocer",
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(createTransactionAs).mockResolvedValue({ transactionId: "new-1", accountIds: ["acc-1"] });
  jest.mocked(saveSplitTransactionAs).mockResolvedValue({ transactionId: "split-1", accountIds: ["acc-1"] });
  jest
    .mocked(loadTransactions)
    .mockImplementation(async (_budgetId, scope) => [
      { ...current, id: "transactionId" in scope ? scope.transactionId : current.id },
    ] as never);
});

describe("writeError", () => {
  it("answers the app's not-found refusals with 404 and the rest with 400", () => {
    expect(writeError(new UserError("accountNotFound"))).toMatchObject({ status: 404, detail: "Account not found" });
    expect(writeError(new UserError("splitNeedsTwoLines"))).toMatchObject({ status: 400 });
    const other = new Error("boom");
    expect(writeError(other)).toBe(other);
  });
});

describe("createTransactions", () => {
  it("checks the ids are in the plan, then creates through the app's own function", async () => {
    const ids = await createTransactions(
      user,
      plan,
      create({ payee_name: "Grocer", category_id: "cat-1", memo: "weekly" }),
    );

    expect(ids).toEqual(["new-1"]);
    expect(requireInPlan).toHaveBeenCalledWith("plan-1", "account", "acc-1");
    expect(requireInPlan).toHaveBeenCalledWith("plan-1", "category", "cat-1");
    expect(createTransactionAs).toHaveBeenCalledWith(user, {
      accountId: "acc-1",
      date: new Date(`${date}T00:00:00Z`),
      payeeName: "Grocer",
      categoryId: "cat-1",
      memo: "weekly",
      amount: -12500,
      linkTransactionId: null,
    });
    expect(setTransactionsClearedAs).not.toHaveBeenCalled();
    expect(approveTransactionsAs).not.toHaveBeenCalled();
    expect(setTransactionsFlagAs).not.toHaveBeenCalled();
  });

  it("sets the cleared status, approval and flag the request asks for", async () => {
    await createTransactions(user, plan, create({ cleared: "cleared", approved: true, flag_color: "green" }));

    expect(setTransactionsClearedAs).toHaveBeenCalledWith(user, ["new-1"], "CLEARED");
    expect(approveTransactionsAs).toHaveBeenCalledWith(user, ["new-1"]);
    expect(setTransactionsFlagAs).toHaveBeenCalledWith(user, ["new-1"], "GREEN");
  });

  it("uses a payee_id's name, and answers 404 for a payee outside the plan", async () => {
    jest.mocked(prisma.payee.findFirst).mockResolvedValueOnce({ name: "Corner Shop" } as never);
    await createTransactions(user, plan, create({ payee_id: "payee-1" }));
    expect(prisma.payee.findFirst).toHaveBeenCalledWith({
      where: { id: "payee-1", budgetId: "plan-1" },
      select: { name: true },
    });
    expect(createTransactionAs).toHaveBeenCalledWith(user, expect.objectContaining({ payeeName: "Corner Shop" }));

    jest.mocked(prisma.payee.findFirst).mockResolvedValueOnce(null);
    await expect(createTransactions(user, plan, create({ payee_id: "elsewhere" }))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("saves a split, turning a Transfer line's payee into its account", async () => {
    jest.mocked(prisma.account.findFirst).mockResolvedValueOnce({ id: "acc-savings" } as never);
    const ids = await createTransactions(
      user,
      plan,
      create({
        payee_name: "Grocer",
        subtransactions: [
          { amount: -10000, category_id: "cat-1" },
          { amount: -2500, payee_name: "Transfer: Savings" },
        ],
      }),
    );

    expect(ids).toEqual(["split-1"]);
    expect(prisma.account.findFirst).toHaveBeenCalledWith({
      where: { budgetId: "plan-1", name: "Savings", closed: false },
      select: { id: true },
    });
    expect(saveSplitTransactionAs).toHaveBeenCalledWith(
      user,
      { accountId: "acc-1" },
      {
        date: new Date(`${date}T00:00:00Z`),
        payeeName: "Grocer",
        memo: null,
        amount: -12500,
        lines: [
          { categoryId: "cat-1", transferAccountId: null, memo: null, amount: -10000 },
          { categoryId: null, transferAccountId: "acc-savings", memo: null, amount: -2500 },
        ],
      },
    );
    expect(createTransactionAs).not.toHaveBeenCalled();
  });

  it("refuses an ordinary payee on a split's line", async () => {
    await expect(
      createTransactions(
        user,
        plan,
        create({ subtransactions: [{ amount: -10000, payee_name: "Grocer" }, { amount: -2500 }] }),
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(saveSplitTransactionAs).not.toHaveBeenCalled();
  });

  it("checks every item of a bulk request before saving any", async () => {
    jest
      .mocked(requireInPlan)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(notFound());
    const transactions = readCreateBody({
      transactions: [
        { account_id: "acc-1", date, amount: -1000 },
        { account_id: "acc-1", date, amount: -2000, category_id: "cat-elsewhere" },
      ],
    }).transactions;

    const refused = await createTransactions(user, plan, transactions).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({ status: 404, detail: "transactions[1]: Resource not found" });
    expect(createTransactionAs).not.toHaveBeenCalled();
  });

  it("names the bulk item the app refused while saving", async () => {
    jest
      .mocked(createTransactionAs)
      .mockResolvedValueOnce({ transactionId: "new-1", accountIds: [] })
      .mockRejectedValueOnce(new UserError("transferAccountNotFound"));
    const transactions = readCreateBody({
      transactions: [
        { account_id: "acc-1", date, amount: -1000 },
        { account_id: "acc-1", date, amount: -2000, payee_name: "Transfer: Nowhere" },
      ],
    }).transactions;

    await expect(createTransactions(user, plan, transactions)).rejects.toMatchObject({
      status: 404,
      detail: "transactions[1]: Transfer account not found",
    });
  });
});

describe("updateTransactions", () => {
  it("changes only the fields sent, through the app's edit function", async () => {
    await updateTransactions(user, plan, [{ id: "t1", fields: readUpdateBody({ transaction: { memo: "new" } }) }]);

    expect(updateTransactionAs).toHaveBeenCalledWith(user, {
      transactionId: "t1",
      date: undefined,
      payeeName: undefined,
      categoryId: undefined,
      memo: "new",
      amount: undefined,
      confirmUnlink: true,
    });
  });

  it("clears the payee when payee_id is null", async () => {
    await updateTransactions(user, plan, [{ id: "t1", fields: readUpdateBody({ transaction: { payee_id: null } }) }]);
    expect(updateTransactionAs).toHaveBeenCalledWith(user, expect.objectContaining({ payeeName: "" }));
  });

  it("answers 404 for a transaction outside the plan", async () => {
    jest.mocked(loadTransactions).mockResolvedValueOnce([]);
    await expect(
      updateTransactions(user, plan, [{ id: "elsewhere", fields: { memo: "x" } }]),
    ).rejects.toMatchObject({ status: 404 });
    expect(updateTransactionAs).not.toHaveBeenCalled();
  });

  it("refuses moving a transaction to another account", async () => {
    await expect(
      updateTransactions(user, plan, [{ id: "t1", fields: { accountId: "acc-2" } }]),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("refuses unclearing a reconciled transaction", async () => {
    jest.mocked(loadTransactions).mockResolvedValueOnce([{ ...current, cleared: "reconciled" }] as never);
    await expect(
      updateTransactions(user, plan, [{ id: "t1", fields: { cleared: "UNCLEARED" } }]),
    ).rejects.toMatchObject({ status: 400 });
    expect(setTransactionsClearedAs).not.toHaveBeenCalled();
  });

  it("saves new lines as a split, keeping what the request leaves out", async () => {
    const fields = readUpdateBody({
      transaction: { subtransactions: [{ amount: -4000, category_id: "a" }, { amount: -5000, category_id: "b" }] },
    });
    await updateTransactions(user, plan, [{ id: "t1", fields }]);

    expect(saveSplitTransactionAs).toHaveBeenCalledWith(
      user,
      { transactionId: "t1" },
      {
        date: new Date("2026-12-01T00:00:00Z"),
        payeeName: "Grocer",
        memo: "old memo",
        amount: -9000,
        lines: [
          { categoryId: "a", transferAccountId: null, memo: null, amount: -4000 },
          { categoryId: "b", transferAccountId: null, memo: null, amount: -5000 },
        ],
      },
    );
    expect(updateTransactionAs).not.toHaveBeenCalled();
  });

  it("approves and flags in bulk", async () => {
    const ids = await updateTransactions(user, plan, [
      { id: "t1", fields: { approved: true } },
      { id: "t2", fields: { flag: null } },
    ]);
    expect(ids).toEqual(["t1", "t2"]);
    expect(approveTransactionsAs).toHaveBeenCalledWith(user, ["t1"]);
    expect(setTransactionsFlagAs).toHaveBeenCalledWith(user, ["t2"], null);
  });
});

describe("deleteTransaction", () => {
  it("deletes through the app's function and answers the row marked deleted", async () => {
    const deleted = await deleteTransaction(user, plan, "t1");
    expect(deleteTransactionAs).toHaveBeenCalledWith(user, "t1");
    expect(deleted).toEqual({ ...current, deleted: true });
  });

  it("answers 404 for a transaction outside the plan", async () => {
    jest.mocked(loadTransactions).mockResolvedValueOnce([]);
    await expect(deleteTransaction(user, plan, "elsewhere")).rejects.toMatchObject({ status: 404 });
    expect(deleteTransactionAs).not.toHaveBeenCalled();
  });
});

describe("assignToCategory", () => {
  it("sets the month's assigned amount and answers the category's figures", async () => {
    jest.mocked(resolvePlan).mockResolvedValue(plan);
    jest.mocked(loadPlanMonth).mockResolvedValue("month" as never);
    jest.mocked(findMonthCategory).mockReturnValue({ id: "cat-1", budgeted: 250000 } as never);

    const category = await assignToCategory(user, "plan-1", "2026-12-01", "cat-1", 250000);

    expect(requireInPlan).toHaveBeenCalledWith("plan-1", "category", "cat-1");
    expect(setAssignedAs).toHaveBeenCalledWith(user, { categoryId: "cat-1", month: "2026-12", budgeted: 250000 });
    expect(loadPlanMonth).toHaveBeenCalledWith(user, "plan-1", "2026-12");
    expect(category).toEqual({ id: "cat-1", budgeted: 250000 });
  });

  it("answers the app's refusal of a month it can't show as a 400", async () => {
    jest.mocked(resolvePlan).mockResolvedValue(plan);
    jest.mocked(setAssignedAs).mockRejectedValue(new UserError("monthOutOfRange"));
    await expect(assignToCategory(user, "plan-1", "2030-01-01", "cat-1", 1000)).rejects.toMatchObject({
      status: 400,
    });
  });
});
