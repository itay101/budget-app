import { parseTransactionListParams } from "@/lib/api/params";
import { loadTransactions, resolvePlan } from "@/lib/api/planData";
import { apiGet, apiWrite, serverKnowledge } from "@/lib/api/route";
import { readBulkUpdateBody, readCreateBody } from "@/lib/api/writeInput";
import { createTransactions, loadTransactionsById, updateTransactions } from "@/lib/api/writes";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/transactions (#278, ADR 0022), with
 * `since_date` and `type=uncategorized|unapproved`. */
export const GET = apiGet<{ planId: string }>(async ({ caller, params, searchParams }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const transactions = await loadTransactions(plan.id, {}, parseTransactionListParams(searchParams));
  return { transactions, server_knowledge: serverKnowledge() };
});

/** POST /api/v1/plans/{plan_id}/transactions (#287, ADR 0024): one
 * `transaction` or a `transactions` list, answered 201 as YNAB does. A
 * "Transfer: <account>" payee_name makes a Transfer; `subtransactions`
 * make a split. */
export const POST = apiWrite<{ planId: string }>(async ({ caller, params, body }) => {
  const { bulk, transactions } = readCreateBody(body);
  const plan = await resolvePlan(caller.user, params.planId);
  const ids = await createTransactions(caller.user, plan, transactions);
  const saved = await loadTransactionsById(plan.id, ids);
  return {
    status: 201,
    data: {
      transaction_ids: ids,
      ...(bulk ? { transactions: saved } : { transaction: saved[0] }),
      duplicate_import_ids: [],
      server_knowledge: serverKnowledge(),
    },
  };
});

/** PATCH /api/v1/plans/{plan_id}/transactions (#287, ADR 0024): updates
 * several transactions by `id`, answered 209 as YNAB does. */
export const PATCH = apiWrite<{ planId: string }>(async ({ caller, params, body }) => {
  const updates = readBulkUpdateBody(body);
  const plan = await resolvePlan(caller.user, params.planId);
  const ids = await updateTransactions(caller.user, plan, updates);
  return {
    status: 209,
    data: {
      transaction_ids: ids,
      transactions: await loadTransactionsById(plan.id, ids),
      server_knowledge: serverKnowledge(),
    },
  };
});
