import { notFound } from "@/lib/api/errors";
import { loadScheduledTransactions, resolvePlan } from "@/lib/api/planData";
import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/scheduled_transactions/{id} (#278, ADR 0022). */
export const GET = apiGet<{ planId: string; scheduledTransactionId: string }>(
  async ({ caller, params }) => {
    const plan = await resolvePlan(caller.user, params.planId);
    const [scheduledTransaction] = await loadScheduledTransactions(plan.id, params.scheduledTransactionId);
    if (!scheduledTransaction) throw notFound();
    return { scheduled_transaction: scheduledTransaction };
  },
);
