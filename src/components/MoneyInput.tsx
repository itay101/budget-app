import type { InputHTMLAttributes } from "react";
import { getCurrencySymbol } from "@/lib/money";

/**
 * A type="number" input for a money amount, YNAB-style: a currency symbol
 * pinned to the input's end edge (right in English, left in Hebrew) and the
 * browser's native spinner buttons hidden (they'd overlap the suffixed layout and aren't useful for entering
 * an amount with a keyboard anyway). Every other prop — value, onChange,
 * name, className, etc. — passes straight through to the <input>.
 * An empty one is marked `money-empty`, so a quiet register row (#301) can
 * hide its currency sign until the row is hovered or the field focused.
 */
export function MoneyInput({
  currency = "USD",
  className = "",
  style,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { currency?: string }) {
  return (
    <div className={"relative" + (isEmpty(props.value) ? " money-empty" : "")}>
      <span className="money-symbol pointer-events-none absolute inset-y-0 end-2 flex items-center text-neutral-600">
        {getCurrencySymbol(currency)}
      </span>
      <input
        type="number"
        step="0.01"
        {...props}
        style={{ paddingInlineEnd: "1.5rem", ...style }}
        className={`no-spinner ${className}`}
      />
    </div>
  );
}

function isEmpty(value: InputHTMLAttributes<HTMLInputElement>["value"]) {
  return value === undefined || value === null || value === "";
}
