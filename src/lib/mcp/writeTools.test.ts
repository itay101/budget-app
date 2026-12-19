import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { ApiGrant, Budget, User } from "@prisma/client";
import { currentApiClient } from "@/lib/apiClientName";
import { badRequest } from "@/lib/api/errors";
import { loadPlanMonth, resolvePlan } from "@/lib/api/planData";
import {
  assignToCategory,
  createTransactions,
  deleteTransaction,
  loadTransactionsById,
  updateTransactions,
} from "@/lib/api/writes";
import { toApiTransaction, type ApiTransactionRow } from "@/lib/api/ynabShape";
import { createBudgetMcpServer } from "@/lib/mcp/server";

jest.mock("@/lib/api/planData", () => ({
  listPlans: jest.fn(),
  loadAccounts: jest.fn(),
  loadPayees: jest.fn(),
  loadPlanMonth: jest.fn(),
  loadScheduledTransactions: jest.fn(),
  loadScopedTransactions: jest.fn(),
  loadTransactions: jest.fn(),
  resolvePlan: jest.fn(),
}));
jest.mock("@/lib/api/writes", () => ({
  assignToCategory: jest.fn(),
  createTransactions: jest.fn(),
  deleteTransaction: jest.fn(),
  loadTransactionsById: jest.fn(),
  updateTransactions: jest.fn(),
}));
jest.mock("@/lib/reflect", () => ({ loadSpendingReport: jest.fn() }));

const user = { id: "u1", defaultBudgetId: "b1" } as User;
const budget = { id: "b1", name: "Home", currency: "USD" } as Budget;

function grant(access: ApiGrant["access"]): ApiGrant {
  return { id: "g1", clientName: "Claude", access } as ApiGrant;
}

const row: ApiTransactionRow = {
  id: "t1",
  date: new Date("2026-12-18T00:00:00Z"),
  amount: -25_000,
  memo: "Power bill",
  cleared: "UNCLEARED",
  approved: true,
  flag: null,
  accountId: "acc-1",
  account: { name: "Checking" },
  payeeId: "p1",
  payee: { name: "Electric Co" },
  categoryId: "cat-1",
  category: { name: "Utilities" },
  importedPayeeName: null,
  transferTransaction: null,
  splitLines: [],
};
const saved = toApiTransaction(row, new Map());

async function connect(access: ApiGrant["access"]) {
  const server = createBudgetMcpServer({ user, grant: grant(access) });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

function body(result: Awaited<ReturnType<Client["callTool"]>>) {
  const [content] = result.content as { type: string; text: string }[];
  return content.text;
}

beforeEach(() => {
  jest.mocked(resolvePlan).mockResolvedValue(budget);
  jest.mocked(loadTransactionsById).mockResolvedValue([saved]);
});

afterEach(() => jest.clearAllMocks());

describe("which tools a connected app gets", () => {
  it("lists no write tools for a read-only grant", async () => {
    const client = await connect("READ");
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("list_transactions");
    expect(names).not.toContain("create_transaction");
    expect(client.getInstructions()).toMatch(/^Read-only/);
  });

  it("adds the four write tools for a read-and-write grant, with delete marked destructive", async () => {
    const client = await connect("READ_WRITE");
    const tools = (await client.listTools()).tools;
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining(["create_transaction", "update_transactions", "delete_transaction", "set_category_assigned"]),
    );
    expect(tools.find((tool) => tool.name === "delete_transaction")?.annotations?.destructiveHint).toBe(true);
    expect(tools.find((tool) => tool.name === "create_transaction")?.annotations?.destructiveHint).toBe(false);
    expect(client.getInstructions()).toMatch(/200 requests an hour/);
  });
});

describe("create_transaction", () => {
  it("saves through the API's writer as the connected app and answers the saved row", async () => {
    let clientDuringWrite: string | undefined;
    jest.mocked(createTransactions).mockImplementation(async () => {
      clientDuringWrite = currentApiClient();
      return ["t1"];
    });
    const client = await connect("READ_WRITE");

    const result = await client.callTool({
      name: "create_transaction",
      arguments: { account_id: "acc-1", date: "2026-12-18", amount: -25_000, payee_name: "Electric Co", category_id: "cat-1" },
    });

    expect(result.isError).toBeFalsy();
    expect(clientDuringWrite).toBe("Claude");
    const [, , fields] = jest.mocked(createTransactions).mock.calls[0];
    expect(fields).toEqual([
      expect.objectContaining({ accountId: "acc-1", amount: -25_000, payeeName: "Electric Co", categoryId: "cat-1" }),
    ]);
    expect(JSON.parse(body(result))).toMatchObject({ id: "t1", amount: -25_000, amount_display: "-$25.00" });
  });

  it("answers a refused write as a tool error the assistant can read", async () => {
    jest.mocked(createTransactions).mockRejectedValue(badRequest("Category not found"));
    const client = await connect("READ_WRITE");

    const result = await client.callTool({
      name: "create_transaction",
      arguments: { account_id: "acc-1", date: "2026-12-18", amount: -1_000 },
    });

    expect(result.isError).toBe(true);
    expect(body(result)).toBe("Category not found");
  });
});

describe("update_transactions", () => {
  it("passes only the fields given, by id", async () => {
    jest.mocked(updateTransactions).mockResolvedValue(["t1"]);
    const client = await connect("READ_WRITE");

    const result = await client.callTool({
      name: "update_transactions",
      arguments: { transactions: [{ id: "t1", approved: true, flag_color: "red" }] },
    });

    expect(result.isError).toBeFalsy();
    const [, , updates] = jest.mocked(updateTransactions).mock.calls[0];
    expect(updates).toEqual([{ id: "t1", fields: { approved: true, flag: "RED" } }]);
    expect(JSON.parse(body(result)).transactions).toHaveLength(1);
  });

  it("hands account_id to the writer, which refuses a move, instead of dropping it and answering success", async () => {
    jest.mocked(updateTransactions).mockResolvedValue(["t1"]);
    const client = await connect("READ_WRITE");

    await client.callTool({
      name: "update_transactions",
      arguments: { transactions: [{ id: "t1", account_id: "acc-2" }] },
    });

    const [, , updates] = jest.mocked(updateTransactions).mock.calls[0];
    expect(updates).toEqual([{ id: "t1", fields: { accountId: "acc-2" } }]);
  });
});

describe("delete_transaction", () => {
  it("deletes through the API's writer and answers what was deleted", async () => {
    jest.mocked(deleteTransaction).mockResolvedValue({ ...saved, deleted: true });
    const client = await connect("READ_WRITE");

    const result = await client.callTool({ name: "delete_transaction", arguments: { transaction_id: "t1" } });

    expect(jest.mocked(deleteTransaction)).toHaveBeenCalledWith(user, budget, "t1");
    expect(JSON.parse(body(result))).toMatchObject({ deleted: true, transaction: { id: "t1" } });
  });
});

describe("set_category_assigned", () => {
  it("sets the month's assigned amount and answers the category and Ready to Assign", async () => {
    jest.mocked(assignToCategory).mockResolvedValue({
      id: "cat-1",
      name: "Utilities",
      hidden: false,
      budgeted: 250_000,
      activity: 0,
      balance: 250_000,
    } as never);
    jest.mocked(loadPlanMonth).mockResolvedValue({ summary: { month: "2026-12-01", to_be_budgeted: 750_000 } } as never);
    const client = await connect("READ_WRITE");

    const result = await client.callTool({
      name: "set_category_assigned",
      arguments: { category_id: "cat-1", month: "2026-12", assigned: 250_000 },
    });

    expect(jest.mocked(assignToCategory)).toHaveBeenCalledWith(user, "b1", "2026-12", "cat-1", 250_000);
    expect(JSON.parse(body(result))).toEqual({
      month: "2026-12-01",
      category: {
        id: "cat-1",
        name: "Utilities",
        hidden: false,
        assigned: 250_000,
        assigned_display: "$250.00",
        activity: 0,
        activity_display: "$0.00",
        available: 250_000,
        available_display: "$250.00",
      },
      ready_to_assign: 750_000,
      ready_to_assign_display: "$750.00",
    });
  });
});
