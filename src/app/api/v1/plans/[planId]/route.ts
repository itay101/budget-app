import { planDetailHandler } from "@/lib/api/plansHandlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans/{plan_id} (#278, ADR 0022): the full plan export. */
export const GET = planDetailHandler("plans");
