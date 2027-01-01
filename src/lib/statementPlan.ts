import { BUDGET_TEMPLATES, DEFAULT_TEMPLATE_ID, type BudgetTemplate } from "./budgetTemplates";
import { splitTemplateName, translateTemplateName } from "./budgetTemplateTranslations";
import type { Locale } from "./locale";
import type { SpendingGroupId } from "./spendingGroups";
import type { GroupSpend } from "./statementSpending";
import { goalTarget, type Goal, type GoalKind } from "./statementGoals";
import { WANT_GROUPS, monthlyShare, suggestedTarget, trimmedTarget, wantsTrim } from "./statementTargets";
import type { Target } from "./targets";

/**
 * The Statement Tool's suggested plan (#344, plan #336, docs/adr/0031):
 * the closest template, adjusted to the spending and the goals. Pure and
 * client-side, so no statement figure leaves the browser to build it.
 */

type SortedGroup = Exclude<SpendingGroupId, "notSpending">;

/**
 * The template category names (English, without emoji, case ignored) that
 * fit a whole spending group, so a group's spending can take that name.
 * Only general names count: "Electric" or "Pet Insurance" would mislabel
 * a group that holds every bill or every premium, so such a group takes
 * its own label instead.
 */
const GROUP_NAMES: Record<SortedGroup, readonly string[]> = {
  housing: ["housing", "mortgage", "rent", "rent/mortgage"],
  utilities: ["utilities"],
  groceries: ["groceries", "grocery store", "groceries + household"],
  dining: ["eating out", "dining out", "take-out/delivery", "coffee/dining out"],
  transport: ["transportation", "car costs"],
  health: ["medical", "health care", "medical costs", "routine medical"],
  insurance: ["insurance", "insurance premiums", "insurance policy premium"],
  kids: ["kids", "kid stuff"],
  shopping: ["shopping", "online shopping"],
  subscriptions: ["subscriptions", "subscriptions & streaming", "subscriptions/streaming services"],
  leisure: ["fun", "entertainment"],
  travel: ["travel", "vacation"],
  gifts: ["gifts", "giving", "gifts & giving", "gifts & holidays"],
  pets: ["pets", "pet"],
  fees: ["fees"],
  cash: ["cash", "atm cash"],
  other: ["miscellaneous", "stuff i forgot"],
};

const NAME_GROUP = new Map<string, SortedGroup>(
  (Object.entries(GROUP_NAMES) as [SortedGroup, readonly string[]][]).flatMap(([group, names]) =>
    names.map((name) => [name, group] as const),
  ),
);

/** The spending group a template category (by its English name) can stand for, or null. */
export function templateCategoryGroup(name: string): SortedGroup | null {
  const words = splitTemplateName(name).words.trim().replace(/\s+/g, " ").replace(/!+$/, "").toLowerCase();
  return NAME_GROUP.get(words) ?? null;
}

type TemplateMatch = { groupName: string; categoryName: string };

/** For each spending group, the first category of `template` that holds it. */
function templateMatches(template: BudgetTemplate): Map<SortedGroup, TemplateMatch> {
  const matches = new Map<SortedGroup, TemplateMatch>();
  for (const group of template.groups) {
    for (const categoryName of group.categories) {
      const holds = templateCategoryGroup(categoryName);
      if (holds && !matches.has(holds)) matches.set(holds, { groupName: group.name, categoryName });
    }
  }
  return matches;
}

/**
 * The templates a plan can start from: the everyday ones, not those for one
 * event (a move, a wedding, a new puppy), whose category names fit only
 * that event. Blank has nothing to match, and the Household list is Hebrew
 * only, with no English names to match.
 */
const EVERYDAY_TEMPLATE_IDS: readonly string[] = [
  "beginner",
  "minimalist",
  "adhd",
  "detailed-starter",
  "family",
  "debt-payoff",
  "emergency-fund",
  "variable-income",
  "values-based",
  "non-monthly-expenses",
  "recently-graduated",
  "retirement",
  "teen",
];
const CANDIDATES = EVERYDAY_TEMPLATE_IDS.map((id) => BUDGET_TEMPLATES.find((t) => t.id === id)!);

/**
 * The template whose categories can name the most of the spending, by
 * amount; of equals, the first in EVERYDAY_TEMPLATE_IDS. The Beginner
 * template when none names any.
 */
export function closestTemplate(spend: readonly GroupSpend[]): BudgetTemplate {
  let best = BUDGET_TEMPLATES.find((t) => t.id === DEFAULT_TEMPLATE_ID)!;
  let bestCovered = 0;
  for (const template of CANDIDATES) {
    const matches = templateMatches(template);
    const covered = spend.reduce((sum, s) => sum + (matches.has(s.group as SortedGroup) ? s.total : 0), 0);
    if (covered > bestCovered) {
      best = template;
      bestCovered = covered;
    }
  }
  return best;
}

export type PlanSource = { kind: "spending"; group: SpendingGroupId } | { kind: "goal"; goal: GoalKind };

export type PlanCategory = {
  key: string;
  name: string;
  target: Target;
  source: PlanSource;
  /** A want's target before it was trimmed to close a monthly shortfall (#379). */
  trimmedFrom?: number;
};

export type PlanGroup = { name: string; categories: PlanCategory[] };

export type SuggestedPlan = { templateId: string; groups: PlanGroup[] };

export type PlanLabels = {
  /** A spending group's name, for a category the template has no match for. */
  spendingGroup: (group: SpendingGroupId) => string;
  goal: (kind: GoalKind) => string;
  /** The category group for spending the template doesn't cover. */
  everydayGroup: string;
  goalsGroup: string;
};

/** Adds `category` to the group named `groupName`, keeping the first of any two categories with one name. */
function place(groups: PlanGroup[], used: Set<string>, groupName: string, category: PlanCategory) {
  const nameKey = categoryNameKey(category.name);
  if (used.has(nameKey)) return;
  used.add(nameKey);
  let group = groups.find((g) => g.name === groupName);
  if (!group) {
    group = { name: groupName, categories: [] };
    groups.push(group);
  }
  group.categories.push(category);
}

/** Template order: where a matched category sits in the template, so groups and categories keep its order. */
function templateOrder(template: BudgetTemplate): Map<string, number> {
  const order = new Map<string, number>();
  template.groups.forEach((g, gi) => g.categories.forEach((c, ci) => order.set(c, gi * 1000 + ci)));
  return order;
}

/**
 * The suggested plan: one category per spending group, named from the
 * closest template where it has one (in its group, in `locale`) and after
 * the spending group where it doesn't (under the everyday group), each
 * with its suggested target; then one category per goal under the goals
 * group. A template category with no spending isn't suggested. With a
 * monthly shortfall, each want's target is trimmed toward closing it, at
 * most 20% (ADR 0041).
 */
export function suggestPlan(input: {
  spend: readonly GroupSpend[];
  months: number;
  goals: readonly Goal[];
  locale: Locale;
  today: Date;
  labels: PlanLabels;
  /** How much more goes out of the bank account than comes in a month; the wants are trimmed toward it (#379). */
  shortfall?: number;
}): SuggestedPlan {
  const template = closestTemplate(input.spend);
  const matches = templateMatches(template);
  const order = templateOrder(template);
  const matched = input.spend
    .filter((s) => matches.has(s.group as SortedGroup))
    .sort((a, b) => order.get(matches.get(a.group as SortedGroup)!.categoryName)! - order.get(matches.get(b.group as SortedGroup)!.categoryName)!);
  const unmatched = input.spend.filter((s) => !matches.has(s.group as SortedGroup));

  const groups: PlanGroup[] = [];
  const used = new Set<string>();
  const targets = new Map(input.spend.map((s) => [s.group, suggestedTarget(s, input.months, input.today)]));
  const wantsMonthly = input.spend
    .filter((s) => WANT_GROUPS.has(s.group))
    .reduce((sum, s) => sum + monthlyShare(targets.get(s.group)!), 0);
  const trim = wantsTrim(input.shortfall ?? 0, wantsMonthly);
  const spendingCategory = (s: GroupSpend, name: string): PlanCategory => {
    const target = targets.get(s.group)!;
    const trimmed = WANT_GROUPS.has(s.group) ? trimmedTarget(target, trim) : target;
    return {
      key: `spending:${s.group}`,
      name,
      target: trimmed,
      source: { kind: "spending", group: s.group },
      ...(trimmed.amount < target.amount ? { trimmedFrom: target.amount } : {}),
    };
  };
  for (const s of matched) {
    const match = matches.get(s.group as SortedGroup)!;
    const groupName = translateTemplateName(match.groupName, input.locale);
    place(groups, used, groupName, spendingCategory(s, translateTemplateName(match.categoryName, input.locale)));
  }
  for (const s of unmatched) {
    place(groups, used, input.labels.everydayGroup, spendingCategory(s, input.labels.spendingGroup(s.group)));
  }
  input.goals.forEach((goal, index) => {
    const name = goal.name ?? input.labels.goal(goal.kind);
    place(groups, used, input.labels.goalsGroup, {
      key: `goal:${index}`,
      name,
      target: goalTarget(goal),
      source: { kind: "goal", goal: goal.kind },
    });
  });
  return { templateId: template.id, groups };
}

/** A category name for matching: its words without emoji, trimmed, spaces collapsed, case ignored. */
export function categoryNameKey(name: string): string {
  const { words } = splitTemplateName(name);
  return (words.trim() || name.trim()).replace(/\s+/g, " ").toLocaleLowerCase();
}

/** A category the Budget already has, by name, and whether a target applies to it this month. */
export type ExistingCategory = { name: string; hasTarget: boolean };

export type ReviewState = "new" | "addTarget" | "hasTarget";

/**
 * What applying a suggested category would do: add it ("new"), add its
 * target to the Budget's category of that name ("addTarget"), or, when
 * that category already has a target, leave it unless the user ticks to
 * replace it ("hasTarget").
 */
export function reviewState(name: string, existing: ReadonlyMap<string, ExistingCategory>): ReviewState {
  const found = existing.get(categoryNameKey(name));
  if (!found) return "new";
  return found.hasTarget ? "hasTarget" : "addTarget";
}

/** The Budget's categories keyed by categoryNameKey. */
export function existingByName(existing: readonly ExistingCategory[]): Map<string, ExistingCategory> {
  return new Map(existing.map((c) => [categoryNameKey(c.name), c]));
}
