import { deleteClosedAccount } from "./deleteAccount";
import { applyBalanceDeltas } from "./ledger";
import { deleteSchedulesTouchingAccount } from "./scheduledEntry";
import { removePaymentCategoryOf } from "@/lib/paymentCategories";
import { UserError } from "@/lib/userError";

jest.mock("./ledger", () => ({ applyBalanceDeltas: jest.fn() }));
jest.mock("./scheduledEntry", () => ({ deleteSchedulesTouchingAccount: jest.fn() }));
jest.mock("@/lib/paymentCategories", () => ({ removePaymentCategoryOf: jest.fn() }));

const date = new Date("2026-12-01T00:00:00Z");

function row(id: string, fields: Record<string, unknown> = {}) {
  return {
    id,
    accountId: "acct-closed",
    date,
    payeeId: null,
    categoryId: "cat-rta",
    memo: null,
    amount: 1_000,
    parentTransactionId: null,
    transferTransactionId: null,
    ...fields,
  };
}

function fakeTx({
  closed = true,
  rows = [] as ReturnType<typeof row>[],
  twins = [] as (ReturnType<typeof row> & { account: { name: string } })[],
} = {}) {
  return {
    account: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        name: "Poalim",
        type: "CHECKING",
        onBudget: true,
        closed,
        balance: 35_655_470,
      }),
      delete: jest.fn().mockResolvedValue({}),
    },
    transaction: {
      findMany: jest.fn().mockResolvedValueOnce(rows).mockResolvedValueOnce(twins),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
  };
}

async function run(tx: ReturnType<typeof fakeTx>) {
  return deleteClosedAccount(tx as never, { budgetId: "budget-1", actorId: "user-1", accountId: "acct-closed" });
}

beforeEach(() => jest.clearAllMocks());

describe("deleteClosedAccount (#335 / ADR 0027)", () => {
  it("refuses an account that isn't closed, and deletes nothing", async () => {
    const tx = fakeTx({ closed: false });

    await expect(run(tx)).rejects.toMatchObject({ key: "deleteAccountNotClosed" });
    await expect(run(fakeTx({ closed: false }))).rejects.toBeInstanceOf(UserError);
    expect(tx.transaction.deleteMany).not.toHaveBeenCalled();
    expect(tx.account.delete).not.toHaveBeenCalled();
  });

  it("deletes every transaction, split lines included, then its schedules, Payment Category and the account", async () => {
    const tx = fakeTx({
      rows: [row("t-start"), row("t-split"), row("t-line-1", { parentTransactionId: "t-split" })],
    });

    expect(await run(tx)).toEqual([]);

    expect(tx.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t-start", "t-split", "t-line-1"] } },
      data: { transferTransactionId: null },
    });
    expect(tx.transaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["t-start", "t-split", "t-line-1"] } },
    });
    expect(deleteSchedulesTouchingAccount).toHaveBeenCalledWith(tx, {
      budgetId: "budget-1",
      actorId: "user-1",
      accountId: "acct-closed",
    });
    expect(removePaymentCategoryOf).toHaveBeenCalledWith(tx, {
      budgetId: "budget-1",
      actorId: "user-1",
      accountId: "acct-closed",
    });
    expect(tx.account.delete).toHaveBeenCalledWith({ where: { id: "acct-closed" } });
  });

  it("audits each deleted transaction and the account", async () => {
    const tx = fakeTx({ rows: [row("t-start", { amount: 35_655_470 })] });

    await run(tx);

    const entries = tx.auditEntry.createMany.mock.calls[0][0].data;
    expect(entries).toEqual([
      expect.objectContaining({ entityType: "TRANSACTION", entityId: "t-start", action: "deleted" }),
    ]);
    expect(tx.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entityType: "ACCOUNT", entityId: "acct-closed", action: "deleted" }),
    });
  });

  it("deletes a Transfer's other side and moves that account's balance back", async () => {
    const tx = fakeTx({
      rows: [row("t-out", { amount: -50_000, transferTransactionId: "t-in" })],
      twins: [
        {
          ...row("t-in", { accountId: "acct-savings", amount: 50_000, transferTransactionId: "t-out" }),
          account: { name: "Savings" },
        },
      ],
    });

    expect(await run(tx)).toEqual(["acct-savings"]);

    expect(tx.transaction.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["t-out", "t-in"] } } });
    expect(applyBalanceDeltas).toHaveBeenCalledWith(tx, new Map([["acct-savings", -50_000]]));
  });

  it("refuses when a Transfer's other side is a line of a split in another account", async () => {
    const tx = fakeTx({
      rows: [row("t-in", { transferTransactionId: "t-line" })],
      twins: [
        {
          ...row("t-line", { accountId: "acct-card", parentTransactionId: "t-parent" }),
          account: { name: "Card" },
        },
      ],
    });

    await expect(run(tx)).rejects.toMatchObject({
      key: "deleteAccountSplitCounterpart",
      values: { account: "Card" },
    });
    expect(tx.transaction.deleteMany).not.toHaveBeenCalled();
    expect(tx.account.delete).not.toHaveBeenCalled();
  });
});
