import { plansListHandler } from "@/lib/api/plansHandlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/budgets: /plans under YNAB's older names (ADR 0022). The
 * paths below a budget are rewritten to /plans in next.config.mjs. */
export const GET = plansListHandler("budgets");
