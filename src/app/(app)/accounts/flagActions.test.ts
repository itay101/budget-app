import {
  setFlagName,
  setTransactionFlag,
  setTransactionsFlag,
} from "@/app/(app)/accounts/flagActions";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getCurrentBudget } from "@/lib/budget";
import {
  accessibleBudgetWhere,
  requireBudgetAccess,
  requireTransactionAccess,
} from "@/lib/authorization";
import { revalidatePath } from "next/cache";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/budget", () => ({ getCurrentBudget: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  accessibleBudgetWhere: jest.fn(() => ({ OR: ["scoped"] })),
  requireBudgetAccess: jest.fn(),
  requireTransactionAccess: jest.fn(),
}));
// The audited* helpers run for real against this client, standing in for
// both `prisma` and the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: {
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    budgetFlagName: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
    },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireTransactionAccess).mockResolvedValue({ user: { id: "user-1" }, budgetId: "budget-1" } as never);
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "user-1" } as never);
  jest.mocked(getCurrentBudget).mockResolvedValue({ id: "budget-1" } as never);
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user: { id: "user-1" }, budget: { id: "budget-1" } } as never);
});

describe("setTransactionFlag (#245)", () => {
  function current(flag: string | null) {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue({ accountId: "account-1", flag } as never);
  }

  it("refuses a split's line, whose flag is the split's (#244)", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue({
      accountId: "account-1",
      flag: null,
      parentTransactionId: "split-1",
    } as never);

    await expect(setTransactionFlag(form({ transactionId: "line-1", flag: "red" }))).rejects.toThrow(/from the split/);
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });

  it("sets a flag on just that row, audits it, and leaves /budget alone", async () => {
    current(null);

    await setTransactionFlag(form({ transactionId: "t-1", flag: "red" }));

    expect(requireTransactionAccess).toHaveBeenCalledWith("t-1");
    expect(prisma.transaction.update).toHaveBeenCalledTimes(1);
    expect(prisma.transaction.update).toHaveBeenCalledWith({ where: { id: "t-1" }, data: { flag: "RED" } });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "TRANSACTION",
        entityId: "t-1",
        changes: { flag: [null, "RED"] },
      }),
    });
    expect(revalidatePath).toHaveBeenCalledWith("/accounts/account-1");
    expect(revalidatePath).not.toHaveBeenCalledWith("/budget");
  });

  it("clears a flag when the flag field is blank", async () => {
    current("BLUE");

    await setTransactionFlag(form({ transactionId: "t-1", flag: "" }));

    expect(prisma.transaction.update).toHaveBeenCalledWith({ where: { id: "t-1" }, data: { flag: null } });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ changes: { flag: ["BLUE", null] } }),
    });
  });

  it("writes nothing when the flag doesn't change", async () => {
    current("GREEN");

    await setTransactionFlag(form({ transactionId: "t-1", flag: "green" }));

    expect(prisma.transaction.update).not.toHaveBeenCalled();
    expect(prisma.auditEntry.create).not.toHaveBeenCalled();
  });

  it("refuses a transaction the user can't access", async () => {
    jest.mocked(requireTransactionAccess).mockRejectedValue(new Error("Budget not found"));

    await expect(setTransactionFlag(form({ transactionId: "t-x", flag: "red" }))).rejects.toThrow("Budget not found");
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });

  it("requires a transactionId", async () => {
    await expect(setTransactionFlag(form({ flag: "red" }))).rejects.toThrow("transactionId is required");
  });
});

describe("setTransactionsFlag (#245 bulk)", () => {
  const row = (id: string, flag: string | null, accountId = "account-1") => ({
    id,
    accountId,
    flag,
    account: { budgetId: "budget-1" },
  });

  it("looks up only accessible rows whose flag would change, and audits each", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      row("t-1", null),
      row("t-2", "RED", "account-2"),
    ] as never);

    await setTransactionsFlag(form({ transactionIds: JSON.stringify(["t-1", "t-2", "t-3", "foreign"]), flag: "blue" }));

    expect(accessibleBudgetWhere).toHaveBeenCalledWith("user-1");
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: ["t-1", "t-2", "t-3", "foreign"] },
          parentTransactionId: null,
          OR: [{ flag: null }, { flag: { not: "BLUE" } }],
          account: { budget: { deleted: false, OR: ["scoped"] } },
        },
      }),
    );
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t-1", "t-2"] } },
      data: { flag: "BLUE" },
    });
    expect(prisma.auditEntry.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ entityId: "t-1", changes: { flag: [null, "BLUE"] } }),
        expect.objectContaining({ entityId: "t-2", changes: { flag: ["RED", "BLUE"] } }),
      ],
    });
    expect(revalidatePath).toHaveBeenCalledWith("/accounts/account-1");
    expect(revalidatePath).toHaveBeenCalledWith("/accounts/account-2");
  });

  it("clearing looks up only flagged rows", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([row("t-1", "RED")] as never);

    await setTransactionsFlag(form({ transactionIds: JSON.stringify(["t-1"]), flag: "" }));

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ flag: { not: null } }) }),
    );
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["t-1"] } }, data: { flag: null } });
  });

  it("writes nothing when no selected row would change", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([] as never);

    await setTransactionsFlag(form({ transactionIds: JSON.stringify(["t-1"]), flag: "red" }));

    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.auditEntry.createMany).not.toHaveBeenCalled();
  });

  it("ignores an empty selection", async () => {
    await setTransactionsFlag(form({ transactionIds: "[]", flag: "red" }));

    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });
});

describe("setFlagName (#245)", () => {
  const key = { budgetId_color: { budgetId: "budget-1", color: "RED" } };

  it("names a color for the current Budget and audits it on the Budget", async () => {
    jest.mocked(prisma.budgetFlagName.findUnique).mockResolvedValue(null);

    await setFlagName(form({ color: "red", name: "  Reimburse " }));

    expect(requireBudgetAccess).toHaveBeenCalledWith("budget-1");
    expect(prisma.budgetFlagName.upsert).toHaveBeenCalledWith({
      where: key,
      create: { budgetId: "budget-1", color: "RED", name: "Reimburse" },
      update: { name: "Reimburse" },
    });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "BUDGET",
        entityId: "budget-1",
        changes: { "flagName.red": [null, "Reimburse"] },
      }),
    });
  });

  it("deletes the name when cleared", async () => {
    jest.mocked(prisma.budgetFlagName.findUnique).mockResolvedValue({ name: "Reimburse" } as never);

    await setFlagName(form({ color: "RED", name: "   " }));

    expect(prisma.budgetFlagName.delete).toHaveBeenCalledWith({ where: key });
    expect(prisma.budgetFlagName.upsert).not.toHaveBeenCalled();
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ changes: { "flagName.red": ["Reimburse", null] } }),
    });
  });

  it("writes nothing when the name is unchanged", async () => {
    jest.mocked(prisma.budgetFlagName.findUnique).mockResolvedValue({ name: "Reimburse" } as never);

    await setFlagName(form({ color: "red", name: "Reimburse" }));

    expect(prisma.budgetFlagName.upsert).not.toHaveBeenCalled();
    expect(prisma.auditEntry.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown color", async () => {
    await expect(setFlagName(form({ color: "pink", name: "x" }))).rejects.toThrow("A valid flag color is required");
  });

  it("refuses a Budget the user can't access", async () => {
    jest.mocked(requireBudgetAccess).mockRejectedValue(new Error("Budget not found"));

    await expect(setFlagName(form({ color: "red", name: "x" }))).rejects.toThrow("Budget not found");
    expect(prisma.budgetFlagName.upsert).not.toHaveBeenCalled();
  });
});
