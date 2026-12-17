/**
 * The plan list and plan detail handlers, shared by `/plans` and the
 * older `/budgets` paths, which name their keys after budgets (ADR 0022).
 */
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { parseBooleanParam } from "@/lib/api/params";
import { defaultPlanSummary, listPlans, planDetail, planSummary, resolvePlan } from "@/lib/api/planData";
import { apiGet, serverKnowledge } from "@/lib/api/route";

export type PlanNames = "plans" | "budgets";

export function plansListHandler(names: PlanNames) {
  return apiGet(async ({ caller, searchParams }) => {
    const includeAccounts = parseBooleanParam(searchParams.get("include_accounts"));
    const plans = await listPlans(caller.user);
    const [summaries, defaultPlan] = await Promise.all([
      Promise.all(plans.map((plan) => planSummary(plan, { includeAccounts }))),
      defaultPlanSummary(caller.user, plans),
    ]);
    const defaultKey = names === "plans" ? "default_plan" : "default_budget";
    return { [names]: summaries, ...(defaultPlan ? { [defaultKey]: defaultPlan } : {}) };
  });
}

export function planDetailHandler(names: PlanNames) {
  return apiGet<{ planId: string }>(async ({ caller, params }) => {
    const plan = await resolvePlan(caller.user, params.planId);
    const detail = await planDetail(plan, currentBudgetMonth());
    return { [names === "plans" ? "plan" : "budget"]: detail, server_knowledge: serverKnowledge() };
  });
}
