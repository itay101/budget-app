import { importedPayeeResolver } from "./importedPayee";
import { findOrCreatePayee } from "./ledger";

jest.mock("./ledger", () => ({
  findOrCreatePayee: jest.fn((_tx, _budgetId, name: string) => Promise.resolve(`payee:${name}`)),
}));

function fakeTx(rules: { payeeId: string; kind: string; text: string; createdAt: Date }[]) {
  return { payeeRenameRule: { findMany: jest.fn(() => Promise.resolve(rules)) } };
}

beforeEach(() => jest.clearAllMocks());

describe("importedPayeeResolver (#276 / ADR 0021)", () => {
  it("uses a matching rule's payee without making one from the bank's text", async () => {
    const tx = fakeTx([{ payeeId: "amazon", kind: "STARTS_WITH", text: "amzn", createdAt: new Date() }]);
    const resolve = importedPayeeResolver(tx as never, "b1", "u1");

    await expect(resolve("AMZN Mktp US*2K4")).resolves.toBe("amazon");
    expect(findOrCreatePayee).not.toHaveBeenCalled();
  });

  it("falls back to the payee of the bank's name, keeping a Hidden Payee hidden", async () => {
    const tx = fakeTx([{ payeeId: "amazon", kind: "STARTS_WITH", text: "amzn", createdAt: new Date() }]);
    const resolve = importedPayeeResolver(tx as never, "b1", "u1");

    await expect(resolve("  Shufersal ")).resolves.toBe("payee:Shufersal");
    expect(findOrCreatePayee).toHaveBeenCalledWith(tx, "b1", "Shufersal", "u1", { unhide: false });
  });

  it("gives a blank name no payee and reads nothing", async () => {
    const tx = fakeTx([]);
    const resolve = importedPayeeResolver(tx as never, "b1", "u1");

    await expect(resolve("   ")).resolves.toBeNull();
    expect(tx.payeeRenameRule.findMany).not.toHaveBeenCalled();
  });

  it("reads the Budget's rules once and resolves each name once", async () => {
    const tx = fakeTx([]);
    const resolve = importedPayeeResolver(tx as never, "b1", "u1");

    await resolve("Coffee");
    await resolve("COFFEE");
    await resolve("Bakery");

    expect(tx.payeeRenameRule.findMany).toHaveBeenCalledTimes(1);
    expect(tx.payeeRenameRule.findMany).toHaveBeenCalledWith({
      where: { budgetId: "b1" },
      select: { payeeId: true, kind: true, text: true, createdAt: true },
    });
    expect(findOrCreatePayee).toHaveBeenCalledTimes(2);
  });
});
