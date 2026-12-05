// Transaction flags (#245): one of six fixed colors per transaction, with
// an optional per-Budget name for each color (BudgetFlagName). Purely
// presentational - nothing in the budget math reads a flag.
//
// No "use client": the server actions validate input with these helpers
// and the flag picker/filter render with them.

import type { FlagColor } from "@prisma/client";

/** The six colors, in the order the picker and filter list them. */
export const FLAG_COLORS: readonly FlagColor[] = [
  "RED",
  "ORANGE",
  "YELLOW",
  "GREEN",
  "BLUE",
  "PURPLE",
];

/** Longest color name a Budget can store; longer input is cut to this. */
export const FLAG_NAME_MAX_LENGTH = 40;

/** A Budget's color names. A missing key means the color is unnamed. */
export type FlagNames = Partial<Record<FlagColor, string>>;

/**
 * Reads a flag color from form or URL input, case-insensitively ("red",
 * "RED"). Anything else, including "", is null: callers treat null as
 * "no flag" (actions) or reject it, never as a color.
 */
export function parseFlagColor(raw: unknown): FlagColor | null {
  const upper = String(raw ?? "").trim().toUpperCase();
  return (FLAG_COLORS as readonly string[]).includes(upper)
    ? (upper as FlagColor)
    : null;
}

/** Trims a color name and caps its length; blank becomes null (unnamed). */
export function normalizeFlagName(raw: unknown): string | null {
  const name = String(raw ?? "").trim().slice(0, FLAG_NAME_MAX_LENGTH).trim();
  return name === "" ? null : name;
}

/** "RED" -> "Red": the label an unnamed color falls back to. */
export function flagColorName(color: FlagColor): string {
  return color.charAt(0) + color.slice(1).toLowerCase();
}

/** What a flag reads as: the Budget's name for it, else the color's name. */
export function flagLabel(color: FlagColor, names: FlagNames): string {
  return names[color] ?? flagColorName(color);
}

/** The `flagName.<color>` key a color-name change is audited under. */
export function flagNameAuditField(color: FlagColor): string {
  return `flagName.${color.toLowerCase()}`;
}
