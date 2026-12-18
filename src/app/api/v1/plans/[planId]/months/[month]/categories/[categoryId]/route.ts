import { findMonthCategory, loadPlanMonth } from "@/lib/api/planData";
import { apiGet, apiWrite, serverKnowledge } from "@/lib/api/route";
import { readAssignBody } from "@/lib/api/writeInput";
import { assignToCategory } from "@/lib/api/writes";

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

/** PATCH /api/v1/plans/{plan_id}/months/{month}/categories/{category_id}
 * (#287, ADR 0024): `{"category": {"budgeted": <milliunits>}}` sets what's
 * assigned to the category that month, as the budget screen does. */
export const PATCH = apiWrite<{ planId: string; month: string; categoryId: string }>(
  async ({ caller, params, body }) => {
    const budgeted = readAssignBody(body);
    const category = await assignToCategory(
      caller.user,
      params.planId,
      params.month,
      params.categoryId,
      budgeted,
    );
    return { data: { category, server_knowledge: serverKnowledge() } };
  },
);
