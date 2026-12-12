"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { FlagColor } from "@prisma/client";
import type { FlagNames } from "@/lib/flags";

/**
 * The flag names and actions (#245) the transactions list needs, handed
 * down through context rather than as TransactionsTable props, so the row,
 * the bulk bar and the filter can each reach them without threading four
 * more props through the table (same pattern as ReconciliationProvider).
 * Outside a provider `useTransactionFlags()` returns null and the flag
 * controls render nothing.
 */
type TransactionFlagsState = {
  flagNames: FlagNames;
  setTransactionFlag: (formData: FormData) => Promise<void>;
  setTransactionsFlag: (formData: FormData) => Promise<void>;
  setFlagName: (formData: FormData) => Promise<void>;
};

const TransactionFlagsContext = createContext<TransactionFlagsState | null>(
  null,
);

export function TransactionFlagsProvider({
  children,
  ...value
}: TransactionFlagsState & { children: ReactNode }) {
  return (
    <TransactionFlagsContext.Provider value={value}>
      {children}
    </TransactionFlagsContext.Provider>
  );
}

export function useTransactionFlags() {
  return useContext(TransactionFlagsContext);
}

/**
 * What a flag reads as in the UI language (#199): the Budget's name for
 * it, else its color's name. The client-side twin of `flagLabel`.
 */
export function useFlagLabel() {
  const t = useTranslations("flags.colors");
  return (color: FlagColor, names: FlagNames) => names[color] ?? t(color);
}
