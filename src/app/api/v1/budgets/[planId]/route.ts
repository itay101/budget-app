import { planDetailHandler } from "@/lib/api/plansHandlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/budgets/{budget_id}: /plans/{plan_id} under YNAB's older
 * names (ADR 0022). */
export const GET = planDetailHandler("budgets");
