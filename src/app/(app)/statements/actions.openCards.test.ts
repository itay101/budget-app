import { openStatementCards } from "./actions";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess } from "@/lib/authorization";
import { createAccountRecord } from "../accounts/createAccountRecord";

/** Opening the cards step's accounts: the bank account with the cards (#370, ADR 0038). */

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/authorization", () => ({ requireBudgetAccess: jest.fn() }));
jest.mock("@/lib/importColumnDetectionCall", () => ({ callColumnDetection: jest.fn() }));
jest.mock("@/lib/payeeSortingCall", () => ({ callPayeeSorting: jest.fn() }));
jest.mock("../accounts/createAccountRecord", () => ({ createAccountRecord: jest.fn() }));
jest.mock("./applyStatementPlan", () => ({ applyPlanRecords: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: { account: { findMany: jest.fn() }, $transaction: jest.fn() },
}));

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  formData.set("budgetId", "b-1");
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

let nextId = 0;

beforeEach(() => {
  jest.clearAllMocks();
  nextId = 0;
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user: { id: "u-1" }, budget: { id: "b-1" } } as never);
  jest.mocked(prisma.account.findMany).mockResolvedValue([] as never);
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn("tx")) as never);
  jest.mocked(createAccountRecord).mockImplementation(async () => `acc-${nextId++}`);
});

it("opens the bank account as Checking with today's balance, then the cards", async () => {
  const result = await openStatementCards(
    form({ bank: JSON.stringify({ name: "Checking", balance: -250 }), cards: JSON.stringify([{ name: "Max", owed: 900 }]) }),
  );
  expect(createAccountRecord).toHaveBeenNthCalledWith(1, "tx", {
    budgetId: "b-1",
    actorId: "u-1",
    name: "Checking",
    type: "CHECKING",
    balance: -250_000,
  });
  expect(createAccountRecord).toHaveBeenNthCalledWith(2, "tx", {
    budgetId: "b-1",
    actorId: "u-1",
    name: "Max",
    type: "CREDIT_CARD",
    balance: -900_000,
  });
  expect(result).toEqual({ bank: { id: "acc-0", name: "Checking" }, opened: [{ id: "acc-1", name: "Max" }], skipped: [] });
});

it("opens the bank account alone when the statement paid no card", async () => {
  const result = await openStatementCards(form({ bank: JSON.stringify({ name: "Checking", balance: 10 }), cards: "[]" }));
  expect(createAccountRecord).toHaveBeenCalledTimes(1);
  expect(result.bank).toEqual({ id: "acc-0", name: "Checking" });
});

it("opens only the cards when no bank account is sent", async () => {
  const result = await openStatementCards(form({ bank: "", cards: JSON.stringify([{ name: "Max", owed: 1 }]) }));
  expect(result.bank).toBeNull();
  expect(createAccountRecord).toHaveBeenCalledWith("tx", expect.objectContaining({ type: "CREDIT_CARD" }));
});

it("skips a bank account whose name the Budget already has", async () => {
  jest.mocked(prisma.account.findMany).mockResolvedValue([{ name: "checking" }] as never);
  const result = await openStatementCards(
    form({ bank: JSON.stringify({ name: "Checking", balance: 1 }), cards: JSON.stringify([{ name: "Max", owed: 1 }]) }),
  );
  expect(result.bank).toBeNull();
  expect(result.skipped).toEqual(["Checking"]);
  expect(result.opened).toEqual([{ id: "acc-0", name: "Max" }]);
});

it("refuses a request with nothing to open, or a malformed bank account", async () => {
  await expect(openStatementCards(form({ bank: "", cards: "[]" }))).rejects.toThrow();
  await expect(openStatementCards(form({ bank: "{}", cards: "[]" }))).rejects.toThrow();
  expect(createAccountRecord).not.toHaveBeenCalled();
});
