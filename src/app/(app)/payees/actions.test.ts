import { combinePayees, deletePayee, renamePayee, setPayeeHidden } from "./actions";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess, requirePayeeAccess } from "@/lib/authorization";
import { revalidatePath } from "next/cache";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requireBudgetAccess: jest.fn(),
  requirePayeeAccess: jest.fn(),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    payee: {
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    transaction: { findMany: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
    scheduledTransaction: { findMany: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
    payeeRenameRule: { findMany: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

function access(name: string, hidden = false) {
  jest.mocked(requirePayeeAccess).mockResolvedValue({
    user: { id: "u1" },
    budgetId: "b1",
    name,
    hidden,
  } as never);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user: { id: "u1" }, budget: { id: "b1" } } as never);
  jest.mocked(prisma.payeeRenameRule.findMany).mockResolvedValue([]);
});

describe("renamePayee (#274)", () => {
  it("renames the payee and audits the old and new name", async () => {
    access("AMZN Mktp");
    jest.mocked(prisma.payee.findMany).mockResolvedValue([
      { id: "p1", name: "AMZN Mktp" },
      { id: "p2", name: "Shufersal" },
    ] as never);

    const result = await renamePayee(form({ payeeId: "p1", name: "  Amazon  " }));

    expect(result).toBeUndefined();
    expect(prisma.payee.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { name: "Amazon" } });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "PAYEE",
        entityId: "p1",
        action: "updated",
        changes: { name: ["AMZN Mktp", "Amazon"] },
      }),
    });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("returns the other payee instead of renaming onto its name", async () => {
    access("AMZN Mktp");
    jest.mocked(prisma.payee.findMany).mockResolvedValue([
      { id: "p1", name: "AMZN Mktp" },
      { id: "p2", name: "Amazon" },
    ] as never);

    const result = await renamePayee(form({ payeeId: "p1", name: "amazon" }));

    expect(result).toEqual({ clashWith: { id: "p2", name: "Amazon" } });
    expect(prisma.payee.update).not.toHaveBeenCalled();
  });

  it("does nothing for an unchanged name", async () => {
    access("Amazon");
    await renamePayee(form({ payeeId: "p1", name: "Amazon" }));
    expect(prisma.payee.findMany).not.toHaveBeenCalled();
    expect(prisma.payee.update).not.toHaveBeenCalled();
  });

  it("refuses a blank name, a built-in payee and a built-in name", async () => {
    access("Amazon");
    await expect(renamePayee(form({ payeeId: "p1", name: "  " }))).rejects.toThrow("Payee name is required");
    await expect(renamePayee(form({ payeeId: "p1", name: "starting balance" }))).rejects.toThrow(
      "built-in payee name",
    );
    access(STARTING_BALANCE_PAYEE);
    await expect(renamePayee(form({ payeeId: "p1", name: "Opening" }))).rejects.toThrow("built-in payee");
    expect(prisma.payee.update).not.toHaveBeenCalled();
  });

  it("refuses a name that would read as a transfer", async () => {
    access("Amazon");
    await expect(renamePayee(form({ payeeId: "p1", name: "Transfer: Savings" }))).rejects.toThrow(
      "kept for transfers",
    );
    expect(prisma.payee.findMany).not.toHaveBeenCalled();
    expect(prisma.payee.update).not.toHaveBeenCalled();
  });
});

describe("setPayeeHidden (#274)", () => {
  it("hides a payee and audits the change", async () => {
    access("Amazon");
    await setPayeeHidden(form({ payeeId: "p1", hidden: "true" }));
    expect(prisma.payee.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { hidden: true } });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entityType: "PAYEE", changes: { hidden: [false, true] } }),
    });
  });

  it("does nothing when the payee is already in that state", async () => {
    access("Amazon", true);
    await setPayeeHidden(form({ payeeId: "p1", hidden: "true" }));
    expect(prisma.payee.update).not.toHaveBeenCalled();
  });

  it("refuses to hide a built-in payee", async () => {
    access(STARTING_BALANCE_PAYEE);
    await expect(setPayeeHidden(form({ payeeId: "p1", hidden: "true" }))).rejects.toThrow("built-in payee");
  });

  it("rejects a malformed hidden value", async () => {
    await expect(setPayeeHidden(form({ payeeId: "p1", hidden: "yes" }))).rejects.toThrow();
  });
});

describe("combinePayees (#274)", () => {
  const combineForm = (keep: string, ids: string[]) =>
    form({ budgetId: "b1", keepPayeeId: keep, payeeIds: JSON.stringify(ids) });

  it("moves transactions and schedules to the kept payee, deletes the rest, and audits each", async () => {
    jest.mocked(prisma.payee.findMany).mockResolvedValue([
      { id: "keep", name: "Amazon" },
      { id: "gone", name: "AMZN Mktp" },
    ] as never);
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      { id: "t1", payeeId: "gone" },
      { id: "line1", payeeId: "gone" },
    ] as never);
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([{ id: "s1", payeeId: "gone" }] as never);

    await combinePayees(combineForm("keep", ["keep", "gone"]));

    expect(requireBudgetAccess).toHaveBeenCalledWith("b1");
    expect(prisma.payee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { budgetId: "b1", id: { in: ["keep", "gone"] } } }),
    );
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t1", "line1"] } },
      data: { payeeId: "keep" },
    });
    expect(prisma.scheduledTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1"] } },
      data: { payeeId: "keep" },
    });
    expect(prisma.payee.deleteMany).toHaveBeenCalledWith({ where: { budgetId: "b1", id: { in: ["gone"] } } });
    const entries = jest.mocked(prisma.auditEntry.createMany).mock.calls[0][0]!.data as Array<Record<string, unknown>>;
    expect(entries).toEqual([
      expect.objectContaining({ entityType: "TRANSACTION", entityId: "t1", changes: { payeeId: ["gone", "keep"] } }),
      expect.objectContaining({ entityType: "TRANSACTION", entityId: "line1", changes: { payeeId: ["gone", "keep"] } }),
      expect.objectContaining({
        entityType: "SCHEDULED_TRANSACTION",
        entityId: "s1",
        changes: { payeeId: ["gone", "keep"] },
      }),
      expect.objectContaining({
        entityType: "PAYEE",
        entityId: "gone",
        action: "combined",
        changes: { name: ["AMZN Mktp", null], combinedIntoPayeeId: [null, "keep"] },
      }),
    ]);
  });

  it("moves the removed payees' rename rules to the kept payee (#276)", async () => {
    jest.mocked(prisma.payee.findMany).mockResolvedValue([
      { id: "keep", name: "Amazon" },
      { id: "gone", name: "AMZN Mktp" },
    ] as never);
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([]);
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([]);
    jest.mocked(prisma.payeeRenameRule.findMany).mockResolvedValue([{ id: "r1", payeeId: "gone" }] as never);

    await combinePayees(combineForm("keep", ["keep", "gone"]));

    expect(prisma.payeeRenameRule.findMany).toHaveBeenCalledWith({
      where: { budgetId: "b1", payeeId: { in: ["gone"] } },
      select: { id: true, payeeId: true },
    });
    expect(prisma.payeeRenameRule.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["r1"] } },
      data: { payeeId: "keep" },
    });
    const entries = jest.mocked(prisma.auditEntry.createMany).mock.calls[0][0]!.data as Array<Record<string, unknown>>;
    expect(entries).toContainEqual(
      expect.objectContaining({
        entityType: "PAYEE_RENAME_RULE",
        entityId: "r1",
        action: "updated",
        changes: { payeeId: ["gone", "keep"] },
      }),
    );
  });

  it("refuses a built-in payee and writes nothing", async () => {
    jest.mocked(prisma.payee.findMany).mockResolvedValue([
      { id: "keep", name: "Amazon" },
      { id: "sb", name: STARTING_BALANCE_PAYEE },
    ] as never);
    await expect(combinePayees(combineForm("keep", ["keep", "sb"]))).rejects.toThrow("Built-in payees");
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.payee.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses a payee from another Budget", async () => {
    jest.mocked(prisma.payee.findMany).mockResolvedValue([{ id: "keep", name: "Amazon" }] as never);
    await expect(combinePayees(combineForm("keep", ["keep", "elsewhere"]))).rejects.toThrow("Payee not found");
  });

  it("refuses fewer than two payees", async () => {
    jest.mocked(prisma.payee.findMany).mockResolvedValue([{ id: "keep", name: "Amazon" }] as never);
    await expect(combinePayees(combineForm("keep", ["keep"]))).rejects.toThrow("at least two payees");
  });

  it("rejects a malformed list of ids", async () => {
    await expect(combinePayees(form({ budgetId: "b1", keepPayeeId: "keep", payeeIds: "{}" }))).rejects.toThrow(
      "payeeIds",
    );
  });
});

describe("deletePayee (#274)", () => {
  it("deletes an unused payee and audits it", async () => {
    access("Typo Payee");
    jest.mocked(prisma.transaction.count).mockResolvedValue(0);
    jest.mocked(prisma.scheduledTransaction.count).mockResolvedValue(0);

    await deletePayee(form({ payeeId: "p1" }));

    expect(prisma.payee.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "PAYEE",
        action: "deleted",
        changes: { name: ["Typo Payee", null], hidden: [false, null] },
      }),
    });
  });

  it("deletes its rename rules with it, auditing each (#276)", async () => {
    access("Typo Payee");
    jest.mocked(prisma.transaction.count).mockResolvedValue(0);
    jest.mocked(prisma.scheduledTransaction.count).mockResolvedValue(0);
    jest.mocked(prisma.payeeRenameRule.findMany).mockResolvedValue([
      { id: "r1", kind: "CONTAINS", text: "typo" },
    ] as never);

    await deletePayee(form({ payeeId: "p1" }));

    expect(prisma.payeeRenameRule.deleteMany).toHaveBeenCalledWith({ where: { payeeId: "p1" } });
    expect(prisma.auditEntry.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          entityType: "PAYEE_RENAME_RULE",
          entityId: "r1",
          action: "deleted",
          changes: { payeeId: ["p1", null], kind: ["CONTAINS", null], text: ["typo", null] },
        }),
      ],
    });
    expect(prisma.payee.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
  });

  it("refuses a payee that a transaction or schedule still uses", async () => {
    access("Amazon");
    jest.mocked(prisma.transaction.count).mockResolvedValue(0);
    jest.mocked(prisma.scheduledTransaction.count).mockResolvedValue(1);
    await expect(deletePayee(form({ payeeId: "p1" }))).rejects.toThrow("still used");
    expect(prisma.payee.delete).not.toHaveBeenCalled();
    expect(prisma.payeeRenameRule.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses a built-in payee", async () => {
    access(STARTING_BALANCE_PAYEE);
    await expect(deletePayee(form({ payeeId: "p1" }))).rejects.toThrow("built-in payee");
  });
});
