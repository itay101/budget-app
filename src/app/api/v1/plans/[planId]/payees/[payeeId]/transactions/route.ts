import { loadScopedTransactions } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/payees/{payee_id}/transactions (#278, ADR
 * 0022), with `since_date` and `type`. */
export const GET = apiGet<{ planId: string; payeeId: string }>(async ({ caller, params, searchParams }) => ({
  transactions: await loadScopedTransactions(caller.user, params.planId, "payee", params.payeeId, searchParams),
  server_knowledge: serverKnowledge(),
}));
