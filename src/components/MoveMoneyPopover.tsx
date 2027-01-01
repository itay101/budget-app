"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { formatMilliunits, milliunitsToInput } from "@/lib/money";
import { READY_TO_ASSIGN } from "@/lib/readyToAssign";
import { AVAILABLE_TONE_CLASS, availableTone } from "@/lib/availableTone";
import { MoneyInput } from "@/components/MoneyInput";
import { AvailableOptions } from "@/components/AvailableOptions";
import { useReadyToAssign } from "@/components/ReadyToAssignContext";
import { usePopover } from "@/components/usePopover";
import { useServerAction } from "@/components/useServerAction";

type CategoryOption = { id: string; name: string; available: number };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

type Direction = "out" | "in";

/**
 * The "Available" figure for a category, rendered as a button that opens a
 * small popover (YNAB-style) for Move Money: click the amount, enter how
 * much and where, done.
 *
 * "Out of" (the default) moves money from this category to another one or
 * back to Ready to Assign. "Into" pulls money into this category from Ready
 * to Assign or another category (#217, amending #134). Ready to Assign, the
 * viewed month's figure, is always the first option, so the button is
 * always enabled. Nothing stops either side going negative; see the
 * `transferAvailable` action.
 *
 * Pass `children` for a custom trigger (the Next-Month Warning callout's
 * category links, #226); the Available amount is the default. The target's
 * "more" chip (#399) opens it "Into", with the amount still needed filled in.
 */
export function MoveMoneyPopover({
  categoryId,
  categoryName,
  month,
  currency,
  available,
  cashOverspending,
  creditOverspending = 0,
  groups,
  transferAvailable,
  children,
  defaultDirection = "out",
  defaultAmount,
  triggerStyle,
  lockDirection,
}: {
  categoryId: string;
  categoryName: string;
  month: string;
  currency: string;
  available: number;
  /** Cash shortfall. When omitted, a negative Available is treated as cash. */
  cashOverspending?: number;
  /** Uncovered card spending. Shown amber unless there is also a cash shortfall. */
  creditOverspending?: number;
  groups: GroupOption[];
  transferAvailable: (formData: FormData) => Promise<void>;
  children?: ReactNode;
  /** Prefill "Into" when covering overspending from the warning (#226). */
  defaultDirection?: Direction;
  /** Milliunits to fill the amount with, e.g. what a target still needs (#399). */
  defaultAmount?: number;
  /** The trigger's tooltip and classes, replacing "Move money" and the default chip or link style. */
  triggerStyle?: { title: string; className: string };
  /** Hide the Out of / Into switch and keep `defaultDirection`, like YNAB's fund and cover popovers (#399). */
  lockDirection?: boolean;
}) {
  const [direction, setDirection] = useState<Direction>(defaultDirection);
  const { open, setOpen, position, triggerRef, panelRef } = usePopover({
    width: 256, // matches the popover's w-64
    align: "right",
    onDismiss: () => setDirection(defaultDirection),
  });

  function close() {
    setOpen(false);
    setDirection(defaultDirection);
  }

  const availableClass = AVAILABLE_TONE_CLASS[availableTone(available, cashOverspending, creditOverspending)];
  const t = useTranslations("budget.moveMoney");
  const trigger = triggerLook({ children, available, currency, availableClass, title: triggerStyle?.title, fallbackTitle: t("title"), className: triggerStyle?.className });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={trigger.title}
        className={trigger.className}
      >
        {trigger.content}
      </button>

      {open && position && (
        <MoveMoneyPanel
          panelRef={panelRef}
          position={position}
          label={t("dialogLabel", { category: categoryName })}
          switcher={<DirectionSwitch direction={direction} categoryName={categoryName} onChange={setDirection} hidden={lockDirection} />}
        >
          <MoveMoneyForm
            categoryId={categoryId}
            month={month}
            currency={currency}
            groups={groups}
            defaultAmount={defaultAmount}
            direction={direction}
            transferAvailable={transferAvailable}
            onClose={close}
          />
        </MoveMoneyPanel>
      )}
    </>
  );
}

/** The popover's floating panel, portalled to the body at the trigger's position. */
function MoveMoneyPanel({
  panelRef,
  position,
  label,
  switcher,
  children,
}: {
  panelRef: React.Ref<HTMLDivElement>;
  position: { top: number; left: number };
  label: string;
  switcher: ReactNode;
  children: ReactNode;
}) {
  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      style={{ position: "fixed", top: position.top, left: position.left }}
      className="z-50 w-64 max-w-[calc(100vw-1rem)] rounded-lg border border-neutral-200 bg-neutral-0 p-3 text-start shadow-lg"
    >
      {switcher}
      {children}
    </div>,
    document.body,
  );
}

/** The trigger's content, classes and tooltip: the caller's when given, else the row's Available chip or a link. */
function triggerLook({
  children,
  available,
  currency,
  availableClass,
  title,
  fallbackTitle,
  className,
}: {
  children?: ReactNode;
  available: number;
  currency: string;
  availableClass: string;
  title?: string;
  fallbackTitle: string;
  className?: string;
}): { content: ReactNode; className: string; title: string } {
  return {
    content: children ?? formatMilliunits(available, currency),
    className: className ?? moveMoneyTriggerClass(Boolean(children), availableClass),
    title: title ?? fallbackTitle,
  };
}

/** The amount button in a row, or a link-styled trigger (the warning's
 * category names, #226). `availableClass` is the row's cash/credit colour. */
function moveMoneyTriggerClass(asLink: boolean, availableClass: string): string {
  if (asLink) {
    return "text-start font-medium text-target-overspent-fg underline-offset-2 hover:underline";
  }
  // A chip that keeps its tint on hover, with a ring to show it opens Move Money.
  return (
    "inline-flex min-h-8 items-center rounded-full px-2.5 py-0.5 font-medium tabular-nums hover:ring-1 hover:ring-neutral-300 focus-visible:ring-2 focus-visible:ring-brand-700 " +
    availableClass
  );
}

/** transferAvailable's fields: the select's other side turned into from and to, by the switch's direction. */
function moveMoneyFields(formData: FormData, direction: Direction, categoryId: string, month: string) {
  const sides = moveMoneySides(direction, categoryId, String(formData.get("other") ?? ""));
  return {
    month,
    amount: String(formData.get("amount") ?? ""),
    fromCategoryId: sides.from,
    toCategoryId: sides.to,
  };
}

/** The select picks where the money goes when moving out, and where it comes from when moving in. */
function otherSideLabel(direction: Direction): "to" | "from" {
  return direction === "out" ? "to" : "from";
}

/** "Out of" moves from this category to `other`; "Into" the reverse. */
function moveMoneySides(direction: Direction, categoryId: string, other: string): { from: string; to: string } {
  return direction === "out" ? { from: categoryId, to: other } : { from: other, to: categoryId };
}

/** The Out of / Into switch at the top of the popover (#217). */
function DirectionSwitch({
  direction,
  categoryName,
  onChange,
  hidden,
}: {
  direction: Direction;
  categoryName: string;
  onChange: (direction: Direction) => void;
  hidden?: boolean;
}) {
  const t = useTranslations("budget.moveMoney");
  if (hidden) return null;
  return (
    <div
      role="radiogroup"
      aria-label={t("direction")}
      className="mb-2 grid grid-cols-2 gap-1 rounded-sm bg-neutral-100 p-0.5 text-small"
    >
      {(["out", "in"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={direction === value}
          onClick={() => onChange(value)}
          className={
            "truncate rounded-sm px-2 py-1 font-medium " +
            (direction === value ? "bg-neutral-0 text-neutral-800 shadow-sm" : "text-neutral-600 hover:text-neutral-800")
          }
        >
          {t.rich(value === "out" ? "outOf" : "into", { category: categoryName, bdi: (chunks) => <bdi>{chunks}</bdi> })}
        </button>
      ))}
    </div>
  );
}

/** The popover's amount, other side and buttons. Ready to Assign, the
 * viewed month's figure, is always the first option. Stays open with the
 * reason when the move is refused; the popover unmounts it on close, so a
 * reopened one starts clean. */
function MoveMoneyForm({
  categoryId,
  month,
  currency,
  groups,
  defaultAmount,
  direction,
  transferAvailable,
  onClose,
}: {
  categoryId: string;
  month: string;
  currency: string;
  groups: GroupOption[];
  defaultAmount?: number;
  direction: Direction;
  transferAvailable: (formData: FormData) => Promise<void>;
  onClose: () => void;
}) {
  const { run, pending, error } = useServerAction(transferAvailable);
  const readyToAssign = useReadyToAssign();
  const t = useTranslations("budget.moveMoney");
  const tCommon = useTranslations("common");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await run(moveMoneyFields(new FormData(e.currentTarget), direction, categoryId, month));
      onClose();
    } catch {
      // error is surfaced via useServerAction's error
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor={`amount-${categoryId}`}
        >
          {t("amount")}
        </label>
        <MoneyInput
          id={`amount-${categoryId}`}
          name="amount"
          currency={currency}
          defaultValue={defaultAmount && defaultAmount > 0 ? milliunitsToInput(defaultAmount) : undefined}
          min="0.01"
          required
          autoFocus
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
      </div>
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor={`other-${categoryId}`}
        >
          {t(otherSideLabel(direction))}
        </label>
        <select
          id={`other-${categoryId}`}
          name="other"
          required
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        >
          {readyToAssign !== null && (
            <option value={READY_TO_ASSIGN}>
              {t("readyToAssignOption", { amount: formatMilliunits(readyToAssign, currency) })}
            </option>
          )}
          <AvailableOptions groups={groups} currency={currency} exclude={categoryId} />
        </select>
      </div>
      {error && (
        <p role="alert" className="text-small text-target-overspent-fg">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
        >
          {tCommon("cancel")}
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {pending ? t("moving") : t("move")}
        </button>
      </div>
    </form>
  );
}
