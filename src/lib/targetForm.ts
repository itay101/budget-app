/**
 * The budget page's target editor (#171) as plain data: the draft its
 * fields edit, seeded from the target in effect, and the form fields
 * setTarget (#170) reads, which parseTargetInput validates. Kept out of
 * the component so the mapping is unit tested.
 */

import { formatBudgetMonth } from "@/lib/budgetMonth";
import { milliunitsToNumber } from "@/lib/money";
import type { Target, TargetCadence } from "@/lib/targets";

/** The editor's kind buttons: Have a balance splits into dated and
 * undated. A Payment Category gets YNAB's two card targets instead (ADR
 * 0043): Pay specific amount monthly, stored as a monthly Set aside, and
 * Pay off balance by date. */
export type EditorKind = "SET_ASIDE" | "REFILL" | "BALANCE_DATED" | "BALANCE" | "PAY_MONTHLY" | "PAY_OFF";

const EDITOR_KINDS: EditorKind[] = ["SET_ASIDE", "REFILL", "BALANCE_DATED", "BALANCE"];

const PAYMENT_EDITOR_KINDS: EditorKind[] = ["PAY_MONTHLY", "PAY_OFF"];

/** The kind buttons a category's editor shows. */
export function editorKinds(payment = false): EditorKind[] {
  return payment ? PAYMENT_EDITOR_KINDS : EDITOR_KINDS;
}

/** Every field the editor shows, as the strings its inputs hold. */
export interface TargetDraft {
  kind: EditorKind;
  cadence: TargetCadence;
  amount: string;
  /** 0 = Sunday ... 6 = Saturday. */
  weekday: string;
  dueDay: string;
  /** `YYYY-MM-DD`, for a yearly target. */
  dueDate: string;
  /** `YYYY-MM`, for a dated balance. */
  dueMonth: string;
}

const EMPTY_DRAFT: TargetDraft = {
  kind: "SET_ASIDE",
  cadence: "MONTHLY",
  amount: "",
  weekday: "1",
  dueDay: "",
  dueDate: "",
  dueMonth: "",
};

function editorKind(target: Target, payment: boolean): EditorKind {
  if (target.kind === "PAY_OFF") return "PAY_OFF";
  if (target.kind !== "BALANCE") {
    if (target.kind === "REFILL") return "REFILL";
    return payment && target.cadence === "MONTHLY" ? "PAY_MONTHLY" : "SET_ASIDE";
  }
  return target.dueDate ? "BALANCE_DATED" : "BALANCE";
}

/** The draft for a target, or a blank first kind when there is none (a
 * monthly Set aside, or for a Payment Category Pay specific amount
 * monthly). Fields the target doesn't use keep their blank defaults. */
export function draftFrom(target: Target | null, payment = false): TargetDraft {
  if (!target || target.kind === "NONE") return { ...EMPTY_DRAFT, kind: editorKinds(payment)[0] };
  const dueDate = target.dueDate ? new Date(target.dueDate) : null;
  const kind = editorKind(target, payment);
  return {
    ...EMPTY_DRAFT,
    kind,
    cadence: target.cadence ?? EMPTY_DRAFT.cadence,
    weekday: target.weekday === null ? EMPTY_DRAFT.weekday : String(target.weekday),
    dueDay: target.dueDay ? String(target.dueDay) : "",
    dueDate: dueDate && target.cadence === "YEARLY" ? dueDate.toISOString().slice(0, 10) : "",
    dueMonth: dueDate && (kind === "BALANCE_DATED" || kind === "PAY_OFF") ? formatBudgetMonth(dueDate) : "",
    amount: kind === "PAY_OFF" ? "" : String(milliunitsToNumber(target.amount)),
  };
}

/** Whether the draft's kind repeats (Set aside, Refill up to) and has a
 * cadence to choose. Pay specific amount monthly repeats but is always
 * monthly. */
export function isRecurring(draft: TargetDraft): boolean {
  return draft.kind === "SET_ASIDE" || draft.kind === "REFILL";
}

/** The form fields setTarget reads for the draft: only the ones its kind
 * and cadence use. */
export function targetFields(draft: TargetDraft): Record<string, string | undefined> {
  if (draft.kind === "PAY_OFF") return { kind: "PAY_OFF", dueMonth: draft.dueMonth };
  if (draft.kind === "PAY_MONTHLY") {
    return { kind: "SET_ASIDE", amount: draft.amount, cadence: "MONTHLY", dueDay: draft.dueDay };
  }
  if (!isRecurring(draft)) {
    const dated = draft.kind === "BALANCE_DATED";
    return { kind: "BALANCE", amount: draft.amount, dated: String(dated), dueMonth: dated ? draft.dueMonth : undefined };
  }
  const only = (cadence: TargetCadence, value: string) => (draft.cadence === cadence ? value : undefined);
  return {
    kind: draft.kind,
    amount: draft.amount,
    cadence: draft.cadence,
    weekday: only("WEEKLY", draft.weekday),
    dueDay: only("MONTHLY", draft.dueDay),
    dueDate: only("YEARLY", draft.dueDate),
  };
}
