import { plansListHandler } from "@/lib/api/plansHandlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/plans (#278, ADR 0022): every Budget the User can open. */
export const GET = plansListHandler("plans");
