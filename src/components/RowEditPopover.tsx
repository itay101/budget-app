"use client";

import { useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { usePopover } from "@/components/usePopover";
import { localeDirection, type Locale } from "@/lib/locale";

/**
 * Show-on-hover classes for a row's tools (#299): hidden until the mouse is
 * over the row (`group/row`) or the tool has keyboard focus, and always
 * shown on a touch screen, where there's no hover. Opacity, not display,
 * so the tool keeps its place and stays in the tab order.
 */
export const showOnRowHover =
  "opacity-0 transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100";

/** The same for a group header's tools, which hover with `group/header`. */
export const showOnHeaderHover =
  "opacity-0 transition-opacity focus-visible:opacity-100 group-hover/header:opacity-100 pointer-coarse:opacity-100";

/**
 * A row's drag handle classes: shown on hover like the other tools, but
 * left out on touch screens, where dragging doesn't work. There, and from
 * the keyboard, the edit box's Move up and Move down do the same.
 */
export function dragHandleClass(hover: string) {
  return `shrink-0 cursor-grab select-none text-neutral-500 hover:text-neutral-600 active:cursor-grabbing pointer-coarse:hidden ${hover}`;
}

/** Holds a drag handle's place in a row that can't be dragged (Credit Card
 * Payments and its categories), so its name lines up with the rows above. */
export function HandleSpacer() {
  return (
    <span aria-hidden="true" className="invisible shrink-0 pointer-coarse:hidden">
      <Icon name="drag_indicator" />
    </span>
  );
}

export type RowMoves = { up?: () => void; down?: () => void };

/**
 * The pencil and small edit box shared by the budget page's category rows
 * and category group headers (#299), in the same style as the sidebar's
 * account edit (#297): a name field with Cancel and Save, Move up and
 * Move down when the row can move that way, and a footer for the row's
 * own buttons (Hide, Delete). Saving an unchanged name just closes it.
 */
export function RowEditPopover({
  triggerLabel,
  triggerClassName,
  title,
  nameLabel,
  name,
  nameNote,
  pending,
  error,
  onRename,
  moves,
  footer,
}: {
  triggerLabel: string;
  /** Usually showOnRowHover or showOnHeaderHover. */
  triggerClassName: string;
  title: string;
  nameLabel: string;
  name: string;
  /** Shown in place of the name field when the name can't be changed. */
  nameNote?: string;
  pending: boolean;
  error?: string | null;
  onRename: (name: string) => Promise<void>;
  moves?: RowMoves;
  /** The footer's buttons; `close` shuts the box first. */
  footer?: (close: () => void) => ReactNode;
}) {
  const rtl = localeDirection(useLocale() as Locale) === "rtl";
  const [draft, setDraft] = useState(name);
  const { open, setOpen, position, triggerRef, panelRef } = usePopover({
    width: 256, // matches the panel's w-64
    // Line the box up with the pencil's start edge in either direction.
    align: rtl ? "right" : "left",
    onDismiss: () => setDraft(name),
  });
  const close = () => setOpen(false);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setDraft(name);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={triggerLabel}
        className={
          "shrink-0 rounded-sm p-1 font-normal normal-case tracking-normal text-neutral-500 hover:bg-neutral-200 hover:text-neutral-700 " +
          (open ? "opacity-100" : triggerClassName)
        }
      >
        <Icon name="edit" label={triggerLabel} />
      </button>

      {open &&
        position &&
        createPortal(
          <EditBox
            panelRef={panelRef}
            position={position}
            title={title}
            footer={footer?.(close)}
            moves={moves && <MoveButtons moves={moves} pending={pending} close={close} />}
            error={error}
          >
            {nameNote ? (
              <p className="text-small text-neutral-600">{nameNote}</p>
            ) : (
              <NameForm
                label={nameLabel}
                name={name}
                draft={draft}
                onDraftChange={setDraft}
                pending={pending}
                onRename={onRename}
                close={close}
              />
            )}
          </EditBox>,
          document.body,
        )}
    </>
  );
}

/** The edit box itself: its title, the name part, then any error, the
 * move buttons and the footer. */
function EditBox({
  panelRef,
  position,
  title,
  children,
  error,
  moves,
  footer,
}: {
  panelRef: React.Ref<HTMLDivElement>;
  position: { top: number; left: number };
  title: string;
  children: ReactNode;
  error?: string | null;
  moves?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={title}
      style={{ position: "fixed", top: position.top, left: position.left }}
      className="z-50 w-64 max-w-[calc(100vw-1rem)] rounded-lg border border-neutral-200 bg-neutral-0 p-3 text-start text-body font-normal normal-case tracking-normal shadow-lg"
    >
      <p className="mb-2 text-small font-medium text-neutral-800">{title}</p>
      {children}
      {error && <p className="mt-2 text-small text-danger">{error}</p>}
      {moves}
      {footer && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-neutral-200 pt-2">
          {footer}
        </div>
      )}
    </div>
  );
}

/** The edit box's name field with Cancel and Save. A blank or unchanged
 * name just closes the box; a refused rename keeps it open. */
function NameForm({
  label,
  name,
  draft,
  onDraftChange,
  pending,
  onRename,
  close,
}: {
  label: string;
  name: string;
  draft: string;
  onDraftChange: (value: string) => void;
  pending: boolean;
  onRename: (name: string) => Promise<void>;
  close: () => void;
}) {
  const t = useTranslations("common");
  const nameId = useId();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || trimmed === name) {
      close();
      return;
    }
    try {
      await onRename(trimmed);
      close();
    } catch {
      // the caller shows the error through `error`
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <div>
        <label className="block text-small text-neutral-600" htmlFor={nameId}>
          {label}
        </label>
        <input
          id={nameId}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          required
          autoFocus
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body text-neutral-800 focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={close}
          className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
        >
          {t("cancel")}
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {t("save")}
        </button>
      </div>
    </form>
  );
}

/** Move up and Move down; each closes the box, then moves. Nothing when
 * the row can't move either way. */
function MoveButtons({ moves, pending, close }: { moves: RowMoves; pending: boolean; close: () => void }) {
  const t = useTranslations("budget.reorder");
  if (!moves.up && !moves.down) return null;
  function run(step: (() => void) | undefined) {
    if (!step) return;
    close();
    step();
  }
  return (
    <div className="mt-3 flex gap-2 border-t border-neutral-200 pt-2">
      <MoveButton icon="arrow_upward" label={t("moveUp")} disabled={pending || !moves.up} onClick={() => run(moves.up)} />
      <MoveButton icon="arrow_downward" label={t("moveDown")} disabled={pending || !moves.down} onClick={() => run(moves.down)} />
    </div>
  );
}

function MoveButton({ icon, label, disabled, onClick }: { icon: string; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-1 rounded-sm px-2 py-1 text-small text-neutral-700 hover:bg-neutral-100 disabled:opacity-40"
    >
      <Icon name={icon} />
      {label}
    </button>
  );
}
