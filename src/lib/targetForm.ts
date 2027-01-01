/**
 * The budget page's target editor (#171) as plain data: the draft its
 * fields edit, seeded from the target in effect, and the form fields
 * setTarget (#170) reads, which parseTargetInput validates. Kept out of
 * the component so the mapping is unit tested.
 *
 * The editor follows YNAB's (ADR 0049): a tab for how often (Weekly,
 * Monthly, Yearly, Custom), the amount and its date, then what to do next
 * time. Custom can repeat every N months or years, or not at all, and
 * only a custom target that doesn't repeat can be "Have a balance of".
 */

import { formatBudgetMonth } from "@/lib/budgetMonth";
import { milliunitsToNumber } from "@/lib/money";
import type { Target, TargetCadence } from "@/lib/targets";

/** What the target does next time: Set aside (another), Refill (Fill) up
 * to, or Have a balance of. A Payment Category gets YNAB's two card
 * targets instead (ADR 0043): Pay specific amount monthly, stored as a
 * monthly Set aside, and Pay off balance by date. */
export type EditorKind = "SET_ASIDE" | "REFILL" | "BALANCE" | "PAY_MONTHLY" | "PAY_OFF";

/** The editor's tabs. */
export const EDITOR_CADENCES: TargetCadence[] = ["WEEKLY", "MONTHLY", "YEARLY", "CUSTOM"];

const PAYMENT_EDITOR_KINDS: EditorKind[] = ["PAY_MONTHLY", "PAY_OFF"];

/** The card target buttons a Payment Category's editor shows. */
export function paymentEditorKinds(): EditorKind[] {
  return PAYMENT_EDITOR_KINDS;
}

export type RepeatUnit = "MONTHS" | "YEARS";

/** A monthly due day that means the month's last day: 31, clamped to
 * each month's length when shown. */
export const LAST_DAY = "31";

/** Every field the editor shows, as the strings its inputs hold. */
export interface TargetDraft {
  kind: EditorKind;
  cadence: TargetCadence;
  amount: string;
  /** 0 = Sunday ... 6 = Saturday. */
  weekday: string;
  /** 1-31; 31 is the last day of the month. */
  dueDay: string;
  /** `YYYY-MM-DD`, for a yearly or custom target (a balance's may be empty). */
  dueDate: string;
  /** `YYYY-MM`, for Pay off balance by date. */
  dueMonth: string;
  /** Custom only: whether it repeats, and every how many months or years. */
  repeat: boolean;
  repeatEvery: string;
  repeatUnit: RepeatUnit;
}

const EMPTY_DRAFT: TargetDraft = {
  kind: "SET_ASIDE",
  cadence: "MONTHLY",
  amount: "",
  weekday: "1",
  dueDay: LAST_DAY,
  dueDate: "",
  dueMonth: "",
  repeat: false,
  repeatEvery: "1",
  repeatUnit: "MONTHS",
};

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function editorKind(target: Target, payment: boolean): EditorKind {
  if (target.kind === "PAY_OFF" || target.kind === "BALANCE" || target.kind === "REFILL") return target.kind;
  return payment && target.cadence === "MONTHLY" ? "PAY_MONTHLY" : "SET_ASIDE";
}

/** A custom target's repeat as the editor shows it: whole years as years. */
function repeatFields(repeatMonths: number | null | undefined): Pick<TargetDraft, "repeat" | "repeatEvery" | "repeatUnit"> {
  if (!repeatMonths) return { repeat: false, repeatEvery: EMPTY_DRAFT.repeatEvery, repeatUnit: "MONTHS" };
  return repeatMonths % 12 === 0
    ? { repeat: true, repeatEvery: String(repeatMonths / 12), repeatUnit: "YEARS" }
    : { repeat: true, repeatEvery: String(repeatMonths), repeatUnit: "MONTHS" };
}

/** The draft for a target, or a blank monthly Set aside (for a Payment
 * Category, Pay specific amount monthly) when there is none. A Have a
 * balance of target shows under Custom, with no repeat. */
export function draftFrom(target: Target | null, payment = false): TargetDraft {
  if (!target || target.kind === "NONE") return { ...EMPTY_DRAFT, kind: payment ? "PAY_MONTHLY" : "SET_ASIDE" };
  const kind = editorKind(target, payment);
  const dueDate = target.dueDate ? new Date(target.dueDate) : null;
  const balance = kind === "BALANCE";
  return {
    ...EMPTY_DRAFT,
    kind,
    cadence: balance ? "CUSTOM" : (target.cadence ?? EMPTY_DRAFT.cadence),
    weekday: target.weekday === null ? EMPTY_DRAFT.weekday : String(target.weekday),
    dueDay: target.dueDay ? String(target.dueDay) : EMPTY_DRAFT.dueDay,
    dueDate: dueDate && (balance || target.cadence === "YEARLY" || target.cadence === "CUSTOM") ? isoDate(dueDate) : "",
    dueMonth: dueDate && kind === "PAY_OFF" ? formatBudgetMonth(dueDate) : "",
    amount: kind === "PAY_OFF" ? "" : String(milliunitsToNumber(target.amount)),
    ...repeatFields(target.repeatMonths),
  };
}

/** The draft on another tab: only Custom without a repeat can be Have a
 * balance of, so another tab makes it a Set aside. */
export function withCadence(draft: TargetDraft, cadence: TargetCadence): TargetDraft {
  const kind = cadence !== "CUSTOM" && draft.kind === "BALANCE" ? "SET_ASIDE" : draft.kind;
  return { ...draft, cadence, kind };
}

/** The draft with its repeat turned on or off; a repeating target can't
 * be Have a balance of. */
export function withRepeat(draft: TargetDraft, repeat: boolean): TargetDraft {
  return { ...draft, repeat, kind: repeat && draft.kind === "BALANCE" ? "SET_ASIDE" : draft.kind };
}

/** What the editor's "I want to" choice is worded as for the draft. */
export type BehaviorLabel = "WEEKLY" | "MONTHLY" | "YEARLY" | "REPEAT" | "ONCE";

export function behaviorLabel(draft: TargetDraft): BehaviorLabel {
  if (draft.cadence !== "CUSTOM") return draft.cadence as BehaviorLabel;
  return draft.repeat ? "REPEAT" : "ONCE";
}

/** The choices for what to do next time, each with its message key. */
export function behaviorChoices(
  draft: TargetDraft,
): { kind: "SET_ASIDE" | "REFILL" | "BALANCE"; message: "setAsideAnother" | "refillUpTo" | "setAside" | "fillUpTo" | "haveBalance" }[] {
  if (behaviorLabel(draft) !== "ONCE") {
    return [
      { kind: "SET_ASIDE", message: "setAsideAnother" },
      { kind: "REFILL", message: "refillUpTo" },
    ];
  }
  return [
    { kind: "SET_ASIDE", message: "setAside" },
    { kind: "REFILL", message: "fillUpTo" },
    { kind: "BALANCE", message: "haveBalance" },
  ];
}

/** The form fields setTarget reads for the draft: only the ones its kind
 * and cadence use. */
export function targetFields(draft: TargetDraft): Record<string, string | undefined> {
  if (draft.kind === "PAY_OFF") return { kind: "PAY_OFF", dueMonth: draft.dueMonth };
  if (draft.kind === "PAY_MONTHLY") {
    return { kind: "SET_ASIDE", amount: draft.amount, cadence: "MONTHLY", dueDay: draft.dueDay };
  }
  if (draft.kind === "BALANCE") {
    const dated = draft.dueDate !== "";
    return { kind: "BALANCE", amount: draft.amount, dated: String(dated), dueMonth: dated ? draft.dueDate.slice(0, 7) : undefined };
  }
  const only = (cadences: TargetCadence[], value: string) => (cadences.includes(draft.cadence) ? value : undefined);
  const repeats = draft.cadence === "CUSTOM" && draft.repeat;
  return {
    kind: draft.kind,
    amount: draft.amount,
    cadence: draft.cadence,
    weekday: only(["WEEKLY"], draft.weekday),
    dueDay: only(["MONTHLY"], draft.dueDay),
    dueDate: only(["YEARLY", "CUSTOM"], draft.dueDate),
    repeatEvery: repeats ? draft.repeatEvery : undefined,
    repeatUnit: repeats ? draft.repeatUnit : undefined,
  };
}
