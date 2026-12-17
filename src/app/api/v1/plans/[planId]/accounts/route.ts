import { loadAccounts, resolvePlan } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/accounts (#278, ADR 0022). */
export const GET = apiGet<{ planId: string }>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  return { accounts: await loadAccounts(plan.id), server_knowledge: serverKnowledge() };
});
