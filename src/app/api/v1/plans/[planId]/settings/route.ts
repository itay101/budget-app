import { planSettings, resolvePlan } from "@/lib/api/planData";
import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/settings (#278, ADR 0022). */
export const GET = apiGet<{ planId: string }>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  return { settings: planSettings(plan) };
});
