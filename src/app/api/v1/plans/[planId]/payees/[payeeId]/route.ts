import { notFound } from "@/lib/api/errors";
import { loadPayees, resolvePlan } from "@/lib/api/planData";
import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/payees/{payee_id} (#278, ADR 0022). */
export const GET = apiGet<{ planId: string; payeeId: string }>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const [payee] = await loadPayees(plan.id, params.payeeId);
  if (!payee) throw notFound();
  return { payee };
});
