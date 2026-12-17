import { loadScopedTransactions } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/categories/{category_id}/transactions (#278, ADR
 * 0022), with `since_date` and `type`. */
export const GET = apiGet<{ planId: string; categoryId: string }>(async ({ caller, params, searchParams }) => ({
  transactions: await loadScopedTransactions(caller.user, params.planId, "category", params.categoryId, searchParams),
  server_knowledge: serverKnowledge(),
}));
