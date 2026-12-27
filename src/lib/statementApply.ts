import { parseTargetInput, type Target } from "./targets";
import { UserError } from "./userError";

/**
 * What the Statement Tool's review step sends to apply (#344, plan #336,
 * docs/adr/0031): the category groups and categories the user kept, each
 * with its suggested target. Only names and targets: no statement row,
 * payee or figure from the files is in it (docs/adr/0028).
 */

/** A target as JSON: amounts in milliunits, a date as yyyy-mm-dd. */
type TargetJson = {
  kind: Target["kind"];
  cadence: Target["cadence"];
  amount: number;
  dueDate: string | null;
};

export type ApplyCategory = { name: string; target: Target; replaceTarget: boolean };

export type ApplyGroup = { name: string; categories: ApplyCategory[] };

export type ApplyPlan = { groups: ApplyGroup[] };

/** How many categories one apply takes. */
export const MAX_APPLY_CATEGORIES = 100;

/** A group or category name's longest length. */
const MAX_APPLY_NAME_LENGTH = 100;

function targetToJson(target: Target): TargetJson {
  return {
    kind: target.kind,
    cadence: target.cadence,
    amount: target.amount,
    dueDate: target.dueDate ? target.dueDate.toISOString().slice(0, 10) : null,
  };
}

/** A plan as the action's form field holds it. */
export function planToJson(plan: ApplyPlan): string {
  return JSON.stringify({
    groups: plan.groups.map((g) => ({
      name: g.name,
      categories: g.categories.map((c) => ({ name: c.name, target: targetToJson(c.target), replaceTarget: c.replaceTarget })),
    })),
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > MAX_APPLY_NAME_LENGTH) throw new UserError("statementPlanInvalid");
  return name;
}

/**
 * A target from JSON, through the target form's own checks
 * (parseTargetInput). Weekly targets aren't suggested, so aren't taken.
 */
function readTarget(value: unknown): Target {
  if (!isRecord(value) || typeof value.amount !== "number" || !Number.isInteger(value.amount)) {
    throw new UserError("statementPlanInvalid");
  }
  if (value.cadence === "WEEKLY") throw new UserError("statementPlanInvalid");
  const dueDate = typeof value.dueDate === "string" ? value.dueDate : "";
  return parseTargetInput({
    kind: String(value.kind ?? ""),
    cadence: String(value.cadence ?? ""),
    amount: String(value.amount / 1000),
    dueDate,
    dated: dueDate ? "true" : "",
    dueMonth: dueDate.slice(0, 7),
  });
}

function readCategory(value: unknown): ApplyCategory {
  if (!isRecord(value)) throw new UserError("statementPlanInvalid");
  return { name: readName(value.name), target: readTarget(value.target), replaceTarget: value.replaceTarget === true };
}

function readGroup(value: unknown): ApplyGroup {
  if (!isRecord(value) || !Array.isArray(value.categories) || value.categories.length === 0) {
    throw new UserError("statementPlanInvalid");
  }
  return { name: readName(value.name), categories: value.categories.map(readCategory) };
}

/**
 * The plan from the action's form field, checked: names present and not
 * too long, between one and MAX_APPLY_CATEGORIES categories, every target
 * complete. Throws a UserError otherwise.
 */
export function parseApplyPlan(json: string): ApplyPlan {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new UserError("statementPlanInvalid");
  }
  if (!isRecord(raw) || !Array.isArray(raw.groups)) throw new UserError("statementPlanInvalid");
  const groups = raw.groups.map(readGroup);
  const count = groups.reduce((n, g) => n + g.categories.length, 0);
  if (count === 0 || count > MAX_APPLY_CATEGORIES) throw new UserError("statementPlanInvalid");
  return { groups };
}
