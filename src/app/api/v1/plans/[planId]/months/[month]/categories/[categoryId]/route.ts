import { findMonthCategory, loadPlanMonth } from "@/lib/api/planData";
import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/months/{month}/categories/{category_id}
 * (#278, ADR 0022): one category's figures for that month. */
export const GET = apiGet<{ planId: string; month: string; categoryId: string }>(
  async ({ caller, params }) => ({
    category: findMonthCategory(
      await loadPlanMonth(caller.user, params.planId, params.month),
      params.categoryId,
    ),
  }),
);
