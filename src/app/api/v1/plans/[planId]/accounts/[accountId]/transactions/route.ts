import { loadScopedTransactions } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/accounts/{account_id}/transactions (#278, ADR
 * 0022), with `since_date` and `type`. */
export const GET = apiGet<{ planId: string; accountId: string }>(async ({ caller, params, searchParams }) => ({
  transactions: await loadScopedTransactions(caller.user, params.planId, "account", params.accountId, searchParams),
  server_knowledge: serverKnowledge(),
}));
