import { parseApiMonth, parseTransactionListParams } from "@/lib/api/params";
import { loadTransactions, resolvePlan } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/months/{month}/transactions (#278, ADR
 * 0022): the month's transactions, with `since_date` and `type`. */
export const GET = apiGet<{ planId: string; month: string }>(async ({ caller, params, searchParams }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const month = parseApiMonth(params.month);
  const transactions = await loadTransactions(plan.id, { month }, parseTransactionListParams(searchParams));
  return { transactions, server_knowledge: serverKnowledge() };
});
