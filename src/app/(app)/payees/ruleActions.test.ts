import { addPayeeRenameRule, deletePayeeRenameRule, updatePayeeRenameRule } from "./ruleActions";
import { prisma } from "@/lib/prisma";
import { requirePayeeAccess, requirePayeeRenameRuleAccess } from "@/lib/authorization";
import { revalidatePath } from "next/cache";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requirePayeeAccess: jest.fn(),
  requirePayeeRenameRuleAccess: jest.fn(),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    payeeRenameRule: {
      findMany: jest.fn(),
      create: jest.fn(() => Promise.resolve({ id: "r-new" })),
      update: jest.fn(),
      delete: jest.fn(),
    },
    auditEntry: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

function payeeAccess(name: string) {
  jest.mocked(requirePayeeAccess).mockResolvedValue({ user: { id: "u1" }, budgetId: "b1", name, hidden: false } as never);
}

function ruleAccess(kind = "CONTAINS", text = "amzn", payeeName = "Amazon") {
  jest.mocked(requirePayeeRenameRuleAccess).mockResolvedValue({
    user: { id: "u1" },
    budgetId: "b1",
    payeeId: "p1",
    kind,
    text,
    payeeName,
  } as never);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(prisma.payeeRenameRule.findMany).mockResolvedValue([]);
});

describe("addPayeeRenameRule (#276 / ADR 0021)", () => {
  it("adds the rule, trimmed, and audits it", async () => {
    payeeAccess("Amazon");

    await addPayeeRenameRule(form({ payeeId: "p1", kind: "STARTS_WITH", text: "  AMZN Mktp " }));

    expect(requirePayeeAccess).toHaveBeenCalledWith("p1");
    expect(prisma.payeeRenameRule.create).toHaveBeenCalledWith({
      data: { budgetId: "b1", payeeId: "p1", kind: "STARTS_WITH", text: "AMZN Mktp" },
    });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "PAYEE_RENAME_RULE",
        entityId: "r-new",
        action: "created",
        changes: { payeeId: [null, "p1"], kind: [null, "STARTS_WITH"], text: [null, "AMZN Mktp"] },
      }),
    });
    expect(revalidatePath).toHaveBeenCalledWith("/payees");
  });

  it("refuses a rule another payee of the Budget already has, naming it", async () => {
    payeeAccess("Amazon");
    jest.mocked(prisma.payeeRenameRule.findMany).mockResolvedValue([
      { id: "r9", kind: "CONTAINS", text: "AMZN", payee: { name: "Amazon Prime" } },
    ] as never);

    await expect(addPayeeRenameRule(form({ payeeId: "p1", kind: "CONTAINS", text: "amzn" }))).rejects.toThrow(
      "Amazon Prime already has a rule like this one",
    );
    expect(prisma.payeeRenameRule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { budgetId: "b1" } }),
    );
    expect(prisma.payeeRenameRule.create).not.toHaveBeenCalled();
  });

  it("refuses a blank or too-long text before touching the Budget", async () => {
    await expect(addPayeeRenameRule(form({ payeeId: "p1", kind: "IS", text: "   " }))).rejects.toThrow(
      "Enter the text",
    );
    await expect(addPayeeRenameRule(form({ payeeId: "p1", kind: "IS", text: "x".repeat(101) }))).rejects.toThrow(
      "at most 100 characters",
    );
    expect(requirePayeeAccess).not.toHaveBeenCalled();
  });

  it("rejects an unknown kind", async () => {
    await expect(addPayeeRenameRule(form({ payeeId: "p1", kind: "REGEX", text: "amzn" }))).rejects.toThrow(
      "rename rule kind",
    );
  });

  it("refuses a rule on a built-in payee", async () => {
    payeeAccess(STARTING_BALANCE_PAYEE);
    await expect(addPayeeRenameRule(form({ payeeId: "p1", kind: "IS", text: "opening" }))).rejects.toThrow(
      "built-in payee",
    );
    expect(prisma.payeeRenameRule.create).not.toHaveBeenCalled();
  });
});

describe("updatePayeeRenameRule (#276 / ADR 0021)", () => {
  it("changes the kind and text and audits both", async () => {
    ruleAccess("CONTAINS", "amzn");

    await updatePayeeRenameRule(form({ ruleId: "r1", kind: "STARTS_WITH", text: "AMZN Mktp" }));

    expect(requirePayeeRenameRuleAccess).toHaveBeenCalledWith("r1");
    expect(prisma.payeeRenameRule.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { kind: "STARTS_WITH", text: "AMZN Mktp" },
    });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "PAYEE_RENAME_RULE",
        entityId: "r1",
        action: "updated",
        changes: { kind: ["CONTAINS", "STARTS_WITH"], text: ["amzn", "AMZN Mktp"] },
      }),
    });
  });

  it("does nothing when nothing changed", async () => {
    ruleAccess("CONTAINS", "amzn");
    await updatePayeeRenameRule(form({ ruleId: "r1", kind: "CONTAINS", text: " amzn " }));
    expect(prisma.payeeRenameRule.findMany).not.toHaveBeenCalled();
    expect(prisma.payeeRenameRule.update).not.toHaveBeenCalled();
  });

  it("lets a rule change its own case without clashing with itself", async () => {
    ruleAccess("CONTAINS", "amzn");
    jest.mocked(prisma.payeeRenameRule.findMany).mockResolvedValue([
      { id: "r1", kind: "CONTAINS", text: "amzn", payee: { name: "Amazon" } },
    ] as never);

    await updatePayeeRenameRule(form({ ruleId: "r1", kind: "CONTAINS", text: "AMZN" }));

    expect(prisma.payeeRenameRule.update).toHaveBeenCalled();
  });

  it("refuses to change a rule on a built-in payee", async () => {
    ruleAccess("CONTAINS", "opening", STARTING_BALANCE_PAYEE);
    await expect(updatePayeeRenameRule(form({ ruleId: "r1", kind: "IS", text: "opening" }))).rejects.toThrow(
      "built-in payee",
    );
    expect(prisma.payeeRenameRule.update).not.toHaveBeenCalled();
  });

  it("refuses to become a copy of another rule", async () => {
    ruleAccess("CONTAINS", "amzn");
    jest.mocked(prisma.payeeRenameRule.findMany).mockResolvedValue([
      { id: "r2", kind: "IS", text: "Netflix", payee: { name: "Netflix" } },
    ] as never);

    await expect(updatePayeeRenameRule(form({ ruleId: "r1", kind: "IS", text: "netflix" }))).rejects.toThrow(
      "Netflix already has a rule like this one",
    );
    expect(prisma.payeeRenameRule.update).not.toHaveBeenCalled();
  });
});

describe("deletePayeeRenameRule (#276 / ADR 0021)", () => {
  it("removes the rule and audits what it was", async () => {
    ruleAccess("ENDS_WITH", "*2K4");

    await deletePayeeRenameRule(form({ ruleId: "r1" }));

    expect(prisma.payeeRenameRule.delete).toHaveBeenCalledWith({ where: { id: "r1" } });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "PAYEE_RENAME_RULE",
        entityId: "r1",
        action: "deleted",
        changes: { payeeId: ["p1", null], kind: ["ENDS_WITH", null], text: ["*2K4", null] },
      }),
    });
    expect(revalidatePath).toHaveBeenCalledWith("/payees");
  });

  it("requires a rule id", async () => {
    await expect(deletePayeeRenameRule(form({}))).rejects.toThrow("ruleId is required");
  });
});
