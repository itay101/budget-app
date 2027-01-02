"use client";

import { useEffect, useRef, useState, type CSSProperties, type InputHTMLAttributes } from "react";
import { formatInputAmount, getCurrencySymbol } from "@/lib/money";

type Props = InputHTMLAttributes<HTMLInputElement> & { currency?: string };

/**
 * A type="number" input for a money amount, with the browser's native
 * spinner buttons hidden. Every other prop — value, onChange, name,
 * className, etc. — passes straight through to the <input>.
 *
 * Away from the keyboard it reads like every other amount in the app
 * (#402): "₪9,425.09", grouped with commas and the symbol on the left, in
 * English and Hebrew. A number input can't show commas, so the formatted
 * amount is laid over it while it isn't focused; focusing it shows the plain
 * number to edit, with the symbol pinned to its left edge.
 *
 * An empty one is marked `money-empty`, so a quiet register row (#301) can
 * hide its currency sign until the row is hovered or the field focused.
 */
export function MoneyInput({ currency = "USD", className = "", style, onFocus, onBlur, onInput, ...props }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(() => String(props.value ?? props.defaultValue ?? ""));
  // A controlled value wins; otherwise the field's own value, read on mount
  // (a form may restore it), whenever it's typed in or left, and when its
  // default changes.
  const raw = props.value !== undefined && props.value !== null ? String(props.value) : typed;
  const { defaultValue } = props;
  const lastDefault = useRef(defaultValue);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    // The saved amount changed elsewhere (Move Money, Auto-Assign): follow
    // it, unless something else was typed in and not saved yet.
    const before = String(lastDefault.current ?? "");
    const after = String(defaultValue ?? "");
    lastDefault.current = defaultValue;
    if (before !== after && input.value === before) input.value = after;
    setTyped(input.value);
  }, [defaultValue]);
  const shown = focused ? "" : formatInputAmount(raw, currency);

  return (
    <div className={"relative" + (raw === "" ? " money-empty" : "")}>
      {!shown && (
        <span className="money-symbol pointer-events-none absolute inset-y-0 left-2 flex items-center text-neutral-600">
          {getCurrencySymbol(currency)}
        </span>
      )}
      <input
        ref={ref}
        type="number"
        step="0.01"
        {...props}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          setTyped(e.currentTarget.value);
          onBlur?.(e);
        }}
        onInput={(e) => {
          setTyped(e.currentTarget.value);
          onInput?.(e);
        }}
        style={{ paddingLeft: "1.5rem", ...(shown ? { color: "transparent" } : null), ...style }}
        className={`no-spinner ${className}`}
      />
      {shown && (
        <div aria-hidden="true" className={className} style={OVERLAY}>
          <span dir="ltr" className="truncate [unicode-bidi:isolate]">
            {shown}
          </span>
        </div>
      )}
    </div>
  );
}

/** Laid exactly over the input, taking its classes for padding, font and alignment but none of its box. */
const OVERLAY: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "auto",
  margin: 0,
  display: "block",
  overflow: "hidden",
  whiteSpace: "nowrap",
  alignContent: "center",
  pointerEvents: "none",
  borderColor: "transparent",
  background: "transparent",
  boxShadow: "none",
};
