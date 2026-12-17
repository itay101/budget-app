import { findMonthCategory, loadPlanMonth } from "@/lib/api/planData";
import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/categories/{category_id} (#278, ADR 0022),
 * at the current month's figures. */
export const GET = apiGet<{ planId: string; categoryId: string }>(async ({ caller, params }) => ({
  category: findMonthCategory(await loadPlanMonth(caller.user, params.planId), params.categoryId),
}));
