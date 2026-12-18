import { notFound } from "@/lib/api/errors";
import { loadTransactions, resolvePlan } from "@/lib/api/planData";
import { apiGet, apiWrite, serverKnowledge } from "@/lib/api/route";
import { readUpdateBody } from "@/lib/api/writeInput";
import { deleteTransaction, loadPlanTransaction, updateTransactions } from "@/lib/api/writes";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id}/transactions/{transaction_id} (#278, ADR
 * 0022). A split's line isn't a transaction of its own: 404. */
export const GET = apiGet<{ planId: string; transactionId: string }>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  const [transaction] = await loadTransactions(plan.id, { transactionId: params.transactionId });
  if (!transaction) throw notFound();
  return { transaction, server_knowledge: serverKnowledge() };
});

type TransactionParams = { planId: string; transactionId: string };

/** PUT /api/v1/plans/{plan_id}/transactions/{transaction_id} (#287, ADR
 * 0024): changes the fields the body sends; the rest stay as they are. */
export const PUT = apiWrite<TransactionParams>(async ({ caller, params, body }) => {
  const fields = readUpdateBody(body);
  const plan = await resolvePlan(caller.user, params.planId);
  await updateTransactions(caller.user, plan, [{ id: params.transactionId, fields }]);
  return {
    data: {
      transaction: await loadPlanTransaction(plan.id, params.transactionId),
      server_knowledge: serverKnowledge(),
    },
  };
});

/** DELETE /api/v1/plans/{plan_id}/transactions/{transaction_id} (#287, ADR
 * 0024): a Transfer's other side and a split's lines go with it. */
export const DELETE = apiWrite<TransactionParams>(async ({ caller, params }) => {
  const plan = await resolvePlan(caller.user, params.planId);
  return {
    data: {
      transaction: await deleteTransaction(caller.user, plan, params.transactionId),
      server_knowledge: serverKnowledge(),
    },
  };
});
