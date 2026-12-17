import { loadPlanMonth } from "@/lib/api/planData";
import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/months/{month} (#278, ADR 0022): the
 * month's totals with every category's figures. */
export const GET = apiGet<{ planId: string; month: string }>(async ({ caller, params }) => {
  const { summary, categories } = await loadPlanMonth(caller.user, params.planId, params.month);
  return { month: { ...summary, categories } };
});
