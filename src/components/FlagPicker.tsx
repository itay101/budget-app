"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { createPortal } from "react-dom";
import type { FlagColor } from "@prisma/client";
import { Icon } from "@/components/Icon";
import { usePopover } from "@/components/usePopover";
import { useFormatError, useServerAction } from "@/components/useServerAction";
import { useFlagLabel, useTransactionFlags } from "@/components/TransactionFlags";
import { FLAG_COLORS, FLAG_NAME_MAX_LENGTH, type FlagNames } from "@/lib/flags";

// Display colors for the six flags (#245). Inline rather than theme tokens:
// they're only ever used for the flag glyph itself.
const FLAG_HEX: Record<FlagColor, string> = {
  RED: "#e5484d",
  ORANGE: "#f76b15",
  YELLOW: "#e2a336",
  GREEN: "#30a46c",
  BLUE: "#0090ff",
  PURPLE: "#8e4ec6",
};

/** The flag glyph in a color, filled; decorative unless given a label. */
function FlagSwatch({ color, label }: { color: FlagColor; label?: string }) {
  return (
    <span style={{ color: FLAG_HEX[color] }} className="inline-flex">
      <Icon name="flag" filled label={label} className="text-base" />
    </span>
  );
}

/** A flag labelled with its name (e.g. the mobile summary row). Renders
 * nothing for no flag or outside a TransactionFlagsProvider. */
export function FlagMark({ flag }: { flag: FlagColor | null }) {
  const t = useTranslations("flags");
  const flagLabel = useFlagLabel();
  const flags = useTransactionFlags();
  if (!flag || !flags) return null;
  return <FlagSwatch color={flag} label={t("flag", { name: flagLabel(flag, flags.flagNames) })} />;
}

/** "Edit names" mode: one input per color, each saved on blur/Enter. */
function FlagNameEditor({
  names,
  setFlagName,
  onDone,
}: {
  names: FlagNames;
  setFlagName: (formData: FormData) => Promise<void>;
  onDone: () => void;
}) {
  const t = useTranslations("flags");
  const nameAction = useServerAction(setFlagName);

  async function save(color: FlagColor, name: string) {
    if ((names[color] ?? "") === name.trim()) return;
    try {
      await nameAction.run({ color, name });
    } catch {
      // surfaced via nameAction.error
    }
  }

  return (
    <div className="space-y-1 px-2 py-1">
      {FLAG_COLORS.map((color) => (
        <label key={color} className="flex items-center gap-2">
          <FlagSwatch color={color} />
          <input
            type="text"
            defaultValue={names[color] ?? ""}
            placeholder={t(`colors.${color}`)}
            maxLength={FLAG_NAME_MAX_LENGTH}
            aria-label={t("nameFor", { color: t(`colors.${color}`) })}
            onBlur={(e) => save(color, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="w-full rounded-sm border border-neutral-200 px-1 py-0.5"
          />
        </label>
      ))}
      {nameAction.error && <p className="text-danger">{nameAction.error}</p>}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onDone}
          disabled={nameAction.pending}
          className="rounded-sm px-2 py-1 font-medium text-brand-700 hover:bg-brand-700/10 disabled:opacity-50"
        >
          {t("done")}
        </button>
      </div>
    </div>
  );
}

/** One picker option: "No flag" (color null) or a color with its label. */
function FlagOption({
  color,
  selected,
  names,
  onChoose,
}: {
  color: FlagColor | null;
  selected: boolean;
  names: FlagNames;
  onChoose: () => void;
}) {
  const t = useTranslations("flags");
  const flagLabel = useFlagLabel();
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-pressed={selected}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-start hover:bg-neutral-100"
    >
      {color ? (
        <FlagSwatch color={color} />
      ) : (
        <Icon name="block" className="text-base text-neutral-400" />
      )}
      <span className="flex-1 truncate">
        {color ? flagLabel(color, names) : t("noFlag")}
      </span>
      {selected && <Icon name="check" className="text-base text-brand-700" />}
    </button>
  );
}

type TriggerProps = {
  ref: React.RefObject<HTMLButtonElement>;
  onClick: () => void;
  disabled?: boolean;
  names: FlagNames;
};

/**
 * The flag popover (#245): "No flag" plus the six colors with their
 * names, and an "Edit names" mode. `onSelect` runs the actual flag write;
 * the popover closes when it succeeds and shows the error if it throws.
 * Renders nothing outside a TransactionFlagsProvider.
 */
function FlagPicker({
  value,
  onSelect,
  disabled,
  renderTrigger,
}: {
  // The current flag, or undefined when there isn't one to mark (the bulk
  // picker: the selected rows may each carry a different flag).
  value: FlagColor | null | undefined;
  onSelect: (flag: FlagColor | null) => Promise<unknown>;
  disabled?: boolean;
  renderTrigger: (props: TriggerProps) => React.ReactNode;
}) {
  const t = useTranslations("flags");
  const flags = useTransactionFlags();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formatError = useFormatError();
  const { open, setOpen, position, triggerRef, panelRef } = usePopover({
    width: 224, // matches w-56
    align: "right",
    onDismiss: () => {
      setEditing(false);
      setError(null);
    },
  });
  if (!flags) return null;
  const names = flags.flagNames;

  async function choose(flag: FlagColor | null) {
    try {
      await onSelect(flag);
      setError(null);
      setOpen(false);
    } catch (err) {
      setError(formatError(err));
    }
  }

  const panel = editing ? (
    <FlagNameEditor
      names={names}
      setFlagName={flags.setFlagName}
      onDone={() => setEditing(false)}
    />
  ) : (
    <>
      {[null, ...FLAG_COLORS].map((color) => (
        <FlagOption
          key={color ?? "none"}
          color={color}
          selected={value === color}
          names={names}
          onChoose={() => choose(color)}
        />
      ))}
      {error && <p className="px-3 py-1 text-danger">{error}</p>}
      <div className="mt-1 border-t border-neutral-100 pt-1">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-start text-neutral-600 hover:bg-neutral-100"
        >
          <Icon name="edit" className="text-base" />
          {t("editNames")}
        </button>
      </div>
    </>
  );

  return (
    <>
      {renderTrigger({
        ref: triggerRef,
        onClick: () => setOpen((o) => !o),
        disabled,
        names,
      })}
      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={t("dialog")}
            style={{ position: "fixed", top: position.top, left: position.left }}
            className="z-50 w-56 overflow-hidden rounded-lg border border-neutral-200 bg-neutral-0 py-1 text-small shadow-lg"
          >
            {panel}
          </div>,
          document.body,
        )}
    </>
  );
}


/** A row's flag button: shows the current flag, opens the picker. */
export function TransactionFlagButton({
  transactionId,
  flag,
}: {
  transactionId: string;
  flag: FlagColor | null;
}) {
  const t = useTranslations("flags");
  const flagLabel = useFlagLabel();
  const flags = useTransactionFlags();
  const action = useServerAction(
    flags?.setTransactionFlag ?? (() => Promise.resolve()),
  );

  return (
    <FlagPicker
      value={flag}
      disabled={action.pending}
      onSelect={(next) => action.run({ transactionId, flag: next ?? "" })}
      renderTrigger={({ ref, onClick, disabled, names }) => {
        const label = flag ? t("flag", { name: flagLabel(flag, names) }) : t("addFlag");
        return (
          <button
            ref={ref}
            type="button"
            onClick={onClick}
            disabled={disabled}
            title={label}
            aria-label={label}
            style={flag ? { color: FLAG_HEX[flag] } : undefined}
            className={
              "rounded-sm p-1 hover:bg-neutral-100 disabled:opacity-50 " +
              (flag ? "" : "text-neutral-400 hover:text-neutral-600")
            }
          >
            <Icon name="flag" filled={flag !== null} className="text-[1.1em]" />
          </button>
        );
      }}
    />
  );
}

/** The bulk bar's "Flag…" button (#41): flags or unflags every selected row. */
export function BulkFlagButton({
  transactionIds,
  onDone,
}: {
  transactionIds: string[];
  onDone: () => void;
}) {
  const t = useTranslations("flags");
  const flags = useTransactionFlags();
  const action = useServerAction(
    flags?.setTransactionsFlag ?? (() => Promise.resolve()),
  );

  async function flagAll(flag: FlagColor | null) {
    await action.run({
      transactionIds: JSON.stringify(transactionIds),
      flag: flag ?? "",
    });
    onDone();
  }

  return (
    <FlagPicker
      value={undefined}
      disabled={action.pending}
      onSelect={flagAll}
      renderTrigger={({ ref, onClick, disabled }) => (
        <button
          ref={ref}
          type="button"
          onClick={onClick}
          disabled={disabled}
          className="flex items-center gap-1 rounded-sm border border-neutral-200 px-2 py-1 text-small font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
        >
          <Icon name="flag" className="text-[1.1em]" />
          {action.pending ? t("flagging") : t("bulk")}
        </button>
      )}
    />
  );
}
