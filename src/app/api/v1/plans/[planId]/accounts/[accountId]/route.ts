import { notFound } from "@/lib/api/errors";
import { loadAccounts, resolvePlan } from "@/lib/api/planData";
import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/accounts/{account_id} (#278, ADR 0022). */
export const GET = apiGet<{ planId: string; accountId: string }>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const [account] = await loadAccounts(plan.id, params.accountId);
  if (!account) throw notFound();
  return { account };
});
