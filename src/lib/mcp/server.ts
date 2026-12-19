/**
 * The budget app's own MCP server (#282, ADR 0023): read tools over the
 * same loaders as the REST API (src/lib/api/planData.ts), so an assistant
 * sees the figures the budget page shows. A server is built per request
 * for the caller that `authenticateApiRequest` let in; every budget is
 * opened through `resolvePlan`, which answers "not found" for a budget
 * the caller can't open. A caller whose grant reads and writes also gets
 * the write tools (#288, src/lib/mcp/writeTools.ts).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { badRequest, notFound } from "@/lib/api/errors";
import type { ApiCaller } from "@/lib/api/bearer";
import {
  listPlans,
  loadAccounts,
  loadPayees,
  loadPlanMonth,
  loadScheduledTransactions,
  loadScopedTransactions,
  loadTransactions,
  resolvePlan,
} from "@/lib/api/planData";
import { parseTransactionListParams } from "@/lib/api/params";
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { loadSpendingReport } from "@/lib/reflect";
import { REFLECT_PRESETS, parseReflectFilters } from "@/lib/reflectFilters";
import {
  DEFAULT_TRANSACTION_LIMIT,
  MAX_TRANSACTION_LIMIT,
  newestTransactions,
  toMcpAccount,
  toMcpBudget,
  toMcpBudgetMonth,
  toMcpCategoryList,
  toMcpPayee,
  toMcpScheduledTransaction,
  toMcpSpendingReport,
  toMcpTransaction,
} from "@/lib/mcp/shape";
import { answer, budgetId, budgetMonth, isoDate } from "@/lib/mcp/tooling";
import { registerWriteTools } from "@/lib/mcp/writeTools";
import { API_REQUESTS_PER_HOUR } from "@/lib/api/rateLimit";

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const READ_INSTRUCTIONS =
  "Read-only access to the user's budgets in the budget app. Amounts are integer milliunits " +
  "(1000 = 1 unit of the budget's currency); each also comes formatted as *_display. " +
  "Tools take an optional budget_id; without it they use the user's default budget.";

const WRITE_INSTRUCTIONS =
  "Access to the user's budgets in the budget app: read them, add, change and delete transactions, " +
  "and set what's assigned to a category. Amounts are integer milliunits (1000 = 1 unit of the " +
  "budget's currency; outflows negative); each answer also comes formatted as *_display. " +
  "Tools take an optional budget_id; without it they use the user's default budget. " +
  "Find ids with the list tools first, and ask the user before deleting. " +
  `Each connected app may make ${API_REQUESTS_PER_HOUR} requests an hour, reads included, so ` +
  "batch changes into update_transactions where you can.";

export function createBudgetMcpServer(caller: ApiCaller): McpServer {
  const { user } = caller;
  const canWrite = caller.grant.access === "READ_WRITE";
  const server = new McpServer(
    { name: "budget-app", version: "1.0.0" },
    { instructions: canWrite ? WRITE_INSTRUCTIONS : READ_INSTRUCTIONS },
  );
  const plan = (id?: string) => resolvePlan(user, id ?? "default");

  server.registerTool(
    "list_budgets",
    {
      title: "List budgets",
      description: "The budgets the user can open, with each one's currency and which one is the default.",
      annotations: READ_ONLY,
    },
    () =>
      answer(async () => {
        const budgets = await listPlans(user);
        return { budgets: budgets.map((budget) => toMcpBudget(budget, user.defaultBudgetId)) };
      }),
  );

  server.registerTool(
    "get_budget_month",
    {
      title: "Get a budget month",
      description:
        "A month as the budget page shows it: Ready to Assign, then each category's Assigned, Activity and Available.",
      inputSchema: {
        budget_id: budgetId,
        month: budgetMonth.optional().describe("The month, like 2026-12. Leave it out for this month."),
      },
      annotations: READ_ONLY,
    },
    ({ budget_id, month }) =>
      answer(async () => {
        const budget = await plan(budget_id);
        return toMcpBudgetMonth(await loadPlanMonth(user, budget.id, month ?? "current"), budget.currency);
      }),
  );

  server.registerTool(
    "list_accounts",
    {
      title: "List accounts",
      description: "The budget's accounts with their working, cleared and uncleared balances.",
      inputSchema: {
        budget_id: budgetId,
        include_closed: z.boolean().optional().describe("Also list closed accounts. Off by default."),
      },
      annotations: READ_ONLY,
    },
    ({ budget_id, include_closed }) =>
      answer(async () => {
        const budget = await plan(budget_id);
        const accounts = await loadAccounts(budget.id);
        return {
          accounts: accounts
            .filter((account) => include_closed || !account.closed)
            .map((account) => toMcpAccount(account, budget.currency)),
        };
      }),
  );

  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description:
        "The budget's category groups and categories with their ids, without figures. " +
        "The Inflow group's Inflow: Ready to Assign is the category for income.",
      inputSchema: { budget_id: budgetId },
      annotations: READ_ONLY,
    },
    ({ budget_id }) =>
      answer(async () => {
        const budget = await plan(budget_id);
        return { category_groups: toMcpCategoryList(await loadPlanMonth(user, budget.id)) };
      }),
  );

  server.registerTool(
    "list_transactions",
    {
      title: "List transactions",
      description:
        `Transactions, newest first, up to ${DEFAULT_TRANSACTION_LIMIT} unless limit says otherwise. ` +
        "Narrow by one account, category or payee, and by date. A split lists its lines inside it. " +
        "truncated says that older matches were left out.",
      inputSchema: {
        budget_id: budgetId,
        account_id: z.string().optional().describe("Only this account's transactions."),
        category_id: z.string().optional().describe("Only this category's transactions, splits included."),
        payee_id: z.string().optional().describe("Only this payee's transactions."),
        since_date: isoDate.optional().describe("On or after this date, like 2026-12-01."),
        until_date: isoDate.optional().describe("On or before this date, like 2026-12-31."),
        type: z
          .enum(["uncategorized", "unapproved"])
          .optional()
          .describe("Only transactions with no category, or only ones not yet approved."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_TRANSACTION_LIMIT)
          .optional()
          .describe(`How many to return, at most ${MAX_TRANSACTION_LIMIT}.`),
      },
      annotations: READ_ONLY,
    },
    ({ budget_id, account_id, category_id, payee_id, since_date, until_date, type, limit }) =>
      answer(async () => {
        const scopes = [
          ["account", account_id],
          ["category", category_id],
          ["payee", payee_id],
        ].filter((entry): entry is ["account" | "category" | "payee", string] => Boolean(entry[1]));
        if (scopes.length > 1) throw badRequest("Give at most one of account_id, category_id and payee_id.");

        const budget = await plan(budget_id);
        const params = new URLSearchParams();
        if (since_date) params.set("since_date", since_date);
        if (type) params.set("type", type);
        const transactions =
          scopes.length === 1
            ? await loadScopedTransactions(user, budget.id, scopes[0][0], scopes[0][1], params)
            : await loadTransactions(budget.id, {}, parseTransactionListParams(params));
        const page = newestTransactions(transactions, { untilDate: until_date, limit });
        return { ...page, transactions: page.transactions.map((t) => toMcpTransaction(t, budget.currency)) };
      }),
  );

  server.registerTool(
    "get_transaction",
    {
      title: "Get a transaction",
      description: "One transaction by its id, with its split lines if it's a split.",
      inputSchema: { budget_id: budgetId, transaction_id: z.string() },
      annotations: READ_ONLY,
    },
    ({ budget_id, transaction_id }) =>
      answer(async () => {
        const budget = await plan(budget_id);
        const [transaction] = await loadTransactions(budget.id, { transactionId: transaction_id });
        if (!transaction) throw notFound("No transaction with that id in this budget.");
        return toMcpTransaction(transaction, budget.currency);
      }),
  );

  server.registerTool(
    "list_payees",
    {
      title: "List payees",
      description: "The budget's payees with their ids.",
      inputSchema: {
        budget_id: budgetId,
        include_hidden: z.boolean().optional().describe("Also list hidden payees. Off by default."),
      },
      annotations: READ_ONLY,
    },
    ({ budget_id, include_hidden }) =>
      answer(async () => {
        const budget = await plan(budget_id);
        const payees = await loadPayees(budget.id);
        return { payees: payees.filter((payee) => include_hidden || !payee.hidden).map(toMcpPayee) };
      }),
  );

  server.registerTool(
    "list_scheduled_transactions",
    {
      title: "List scheduled transactions",
      description: "Upcoming scheduled transactions, soonest first, with how often each repeats.",
      inputSchema: { budget_id: budgetId },
      annotations: READ_ONLY,
    },
    ({ budget_id }) =>
      answer(async () => {
        const budget = await plan(budget_id);
        const scheduled = await loadScheduledTransactions(budget.id);
        return {
          scheduled_transactions: scheduled.map((schedule) => toMcpScheduledTransaction(schedule, budget.currency)),
        };
      }),
  );

  server.registerTool(
    "get_spending_report",
    {
      title: "Get the spending report",
      description:
        "Spending per category group and category over whole months, as Reflect's Spending report shows it. " +
        "Pick a preset range, or from_month and to_month. The default is the last 6 months.",
      inputSchema: {
        budget_id: budgetId,
        preset: z.enum(REFLECT_PRESETS as [string, ...string[]]).optional().describe("A range ending this month."),
        from_month: budgetMonth.optional().describe("First month, like 2026-07. Needs to_month."),
        to_month: budgetMonth.optional().describe("Last month, like 2026-12. Needs from_month."),
        account_ids: z.array(z.string()).optional().describe("Only these accounts. All on-budget accounts by default."),
        category_ids: z.array(z.string()).optional().describe("Only these categories. All by default."),
      },
      annotations: READ_ONLY,
    },
    ({ budget_id, preset, from_month, to_month, account_ids, category_ids }) =>
      answer(async () => {
        if (Boolean(from_month) !== Boolean(to_month)) throw badRequest("Give both from_month and to_month.");
        const budget = await plan(budget_id);
        const filters = parseReflectFilters(
          { range: preset, from: from_month, to: to_month, account: account_ids, category: category_ids },
          currentBudgetMonth(),
        );
        return toMcpSpendingReport(await loadSpendingReport(budget.id, filters), budget.currency);
      }),
  );

  if (canWrite) registerWriteTools(server, caller);
  return server;
}
