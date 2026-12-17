import { groupCategories, loadPlanMonth } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/categories (#278, ADR 0022): category
 * groups with their categories, at the current month's figures. */
export const GET = apiGet<{ planId: string }>(async ({ caller, params }) => {
  const month = await loadPlanMonth(caller.user, params.planId);
  return { category_groups: groupCategories(month), server_knowledge: serverKnowledge() };
});
