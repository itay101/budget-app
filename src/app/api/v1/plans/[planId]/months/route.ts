import { loadMonths, resolvePlan } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/months (#278, ADR 0022): every month the
 * budget page can show, oldest first. */
export const GET = apiGet<{ planId: string }>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const months = await loadMonths(plan.id);
  return { months: months.map((m) => m.summary), server_knowledge: serverKnowledge() };
});
