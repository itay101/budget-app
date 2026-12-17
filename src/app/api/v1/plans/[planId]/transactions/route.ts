import { parseTransactionListParams } from "@/lib/api/params";
import { loadTransactions, resolvePlan } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/transactions (#278, ADR 0022), with
 * `since_date` and `type=uncategorized|unapproved`. */
export const GET = apiGet<{ planId: string }>(async ({ caller, params, searchParams }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const transactions = await loadTransactions(plan.id, {}, parseTransactionListParams(searchParams));
  return { transactions, server_knowledge: serverKnowledge() };
});
