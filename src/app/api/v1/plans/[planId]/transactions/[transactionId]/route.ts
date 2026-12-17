import { notFound } from "@/lib/api/errors";
import { loadTransactions, resolvePlan } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/transactions/{transaction_id} (#278, ADR
 * 0022). A split's line isn't a transaction of its own: 404. */
export const GET = apiGet<{ planId: string; transactionId: string }>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const [transaction] = await loadTransactions(plan.id, { transactionId: params.transactionId });
  if (!transaction) throw notFound();
  return { transaction, server_knowledge: serverKnowledge() };
});
