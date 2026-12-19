/**
 * The MCP server's write tools (#288, ADR 0024): transactions and assigned
 * amounts, for a connected app the user let read and write. Each tool hands
 * its input to the REST API's own readers and writers (src/lib/api/
 * writeInput.ts and writes.ts), so the rules, errors and audit entries are
 * the same as the API's, and runs inside withApiClient so the audit trail
 * names the app.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ApiCaller } from "@/lib/api/bearer";
import { withApiClient } from "@/lib/api/clientContext";
import { loadPlanMonth, resolvePlan } from "@/lib/api/planData";
import { MAX_BULK_TRANSACTIONS, readBulkUpdateBody, readCreateBody } from "@/lib/api/writeInput";
import {
  assignToCategory,
  createTransactions,
  deleteTransaction,
  loadTransactionsById,
  updateTransactions,
} from "@/lib/api/writes";
import { toMcpMonthCategory, toMcpTransaction } from "@/lib/mcp/shape";
import { answer, budgetId, budgetMonth, isoDate } from "@/lib/mcp/tooling";
import { formatMilliunits } from "@/lib/money";

const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

const milliunits = z.number().int();

const splitLine = z.object({
  amount: milliunits.describe("The line's amount in milliunits; the lines add up to the transaction's amount."),
  category_id: z.string().nullable().optional().describe("The line's category."),
  memo: z.string().nullable().optional(),
  payee_name: z
    .string()
    .nullable()
    .optional()
    .describe("Only 'Transfer: <account name>', to move this line's money to that account."),
});

/** The fields a write may set, in the REST API's (YNAB's) names. */
const transactionFields = {
  date: isoDate.describe("The date, like 2026-12-18."),
  amount: milliunits.describe("Milliunits: negative for money out, positive for money in. -12500 is 12.50 out."),
  payee_id: z.string().nullable().optional().describe("A payee's id from list_payees. null clears the payee."),
  payee_name: z
    .string()
    .nullable()
    .optional()
    .describe("A payee by name, made if it's new. 'Transfer: <account name>' makes a transfer to that account."),
  category_id: z
    .string()
    .nullable()
    .optional()
    .describe("A category's id from list_categories. null leaves it uncategorized. Leave out for a split."),
  memo: z.string().nullable().optional(),
  cleared: z.enum(["cleared", "uncleared"]).optional(),
  approved: z.literal(true).optional().describe("true approves it. Transactions can't be unapproved."),
  flag_color: z
    .enum(["red", "orange", "yellow", "green", "blue", "purple"])
    .nullable()
    .optional()
    .describe("null removes the flag."),
  subtransactions: z
    .array(splitLine)
    .optional()
    .describe("Split lines. Saving lines replaces the transaction's lines."),
};

/** The tool's arguments without the ones it was called without. */
function given(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));
}

export function registerWriteTools(server: McpServer, { user, grant }: ApiCaller): void {
  const write = <T>(run: () => Promise<T>) => answer(() => withApiClient(grant.clientName, run));

  server.registerTool(
    "create_transaction",
    {
      title: "Create a transaction",
      description:
        "Adds a transaction to an account. It starts approved and uncleared unless cleared says otherwise. " +
        "Give category_id, or subtransactions for a split. For income, use Inflow: Ready to Assign from list_categories.",
      inputSchema: {
        budget_id: budgetId,
        account_id: z.string().describe("The account's id from list_accounts."),
        ...transactionFields,
      },
      annotations: WRITE,
    },
    ({ budget_id, ...fields }) =>
      write(async () => {
        const budget = await resolvePlan(user, budget_id ?? "default");
        const { transactions } = readCreateBody({ transaction: given(fields) });
        const ids = await createTransactions(user, budget, transactions);
        const [saved] = await loadTransactionsById(budget.id, ids);
        return toMcpTransaction(saved, budget.currency);
      }),
  );

  server.registerTool(
    "update_transactions",
    {
      title: "Update transactions",
      description:
        `Changes up to ${MAX_BULK_TRANSACTIONS} transactions at once, by id. Only the fields given change. ` +
        "Use it to recategorize, approve, flag, clear, or fix a date, amount, payee or memo. " +
        "Every change is checked before any is saved.",
      inputSchema: {
        budget_id: budgetId,
        transactions: z
          .array(
            z.object({
              id: z.string().describe("The transaction's id."),
              account_id: z
                .string()
                .optional()
                .describe("Can't change: delete the transaction and create it in the other account."),
              ...partial(transactionFields),
            }),
          )
          .min(1)
          .max(MAX_BULK_TRANSACTIONS),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    ({ budget_id, transactions }) =>
      write(async () => {
        const budget = await resolvePlan(user, budget_id ?? "default");
        const updates = readBulkUpdateBody({ transactions: transactions.map(given) });
        const ids = await updateTransactions(user, budget, updates);
        const saved = await loadTransactionsById(budget.id, ids);
        return { transactions: saved.map((t) => toMcpTransaction(t, budget.currency)) };
      }),
  );

  server.registerTool(
    "delete_transaction",
    {
      title: "Delete a transaction",
      description:
        "Deletes one transaction for good. A transfer's other side and a split's lines go with it. " +
        "Ask the user before deleting.",
      inputSchema: { budget_id: budgetId, transaction_id: z.string() },
      annotations: { ...WRITE, destructiveHint: true },
    },
    ({ budget_id, transaction_id }) =>
      write(async () => {
        const budget = await resolvePlan(user, budget_id ?? "default");
        const deleted = await deleteTransaction(user, budget, transaction_id);
        return { deleted: true, transaction: toMcpTransaction(deleted, budget.currency) };
      }),
  );

  server.registerTool(
    "set_category_assigned",
    {
      title: "Set a category's assigned amount",
      description:
        "Sets how much is assigned to a category in a month, replacing what was there. " +
        "Answers with the category's new figures and the month's Ready to Assign.",
      inputSchema: {
        budget_id: budgetId,
        category_id: z.string().describe("The category's id from list_categories."),
        month: budgetMonth.optional().describe("The month, like 2026-12. Leave it out for this month."),
        assigned: milliunits.describe("The new assigned amount in milliunits. 250000 is 250.00."),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    ({ budget_id, category_id, month, assigned }) =>
      write(async () => {
        const budget = await resolvePlan(user, budget_id ?? "default");
        const category = await assignToCategory(user, budget.id, month ?? "current", category_id, assigned);
        const after = await loadPlanMonth(user, budget.id, month ?? "current");
        return {
          month: after.summary.month,
          category: toMcpMonthCategory(category, budget.currency),
          ready_to_assign: after.summary.to_be_budgeted,
          ready_to_assign_display: formatMilliunits(after.summary.to_be_budgeted, budget.currency),
        };
      }),
  );
}

/** The same fields, every one optional, for an update. */
function partial<T extends Record<string, z.ZodType>>(shape: T) {
  return Object.fromEntries(Object.entries(shape).map(([key, schema]) => [key, schema.optional()])) as {
    [K in keyof T]: z.ZodOptional<T[K]>;
  };
}
