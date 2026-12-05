import type { ReactNode } from "react";
import { TransactionFlagsProvider } from "@/components/TransactionFlags";
import type { FlagNames } from "@/lib/flags";
import { setFlagName, setTransactionFlag, setTransactionsFlag } from "./flagActions";

/**
 * Binds the flag server actions (#245) to TransactionFlagsProvider once,
 * for both account pages (a single account and /accounts/all), so neither
 * page repeats the wiring.
 */
export function AccountFlagsProvider({
  flagNames,
  children,
}: {
  flagNames: FlagNames;
  children: ReactNode;
}) {
  return (
    <TransactionFlagsProvider
      flagNames={flagNames}
      setTransactionFlag={setTransactionFlag}
      setTransactionsFlag={setTransactionsFlag}
      setFlagName={setFlagName}
    >
      {children}
    </TransactionFlagsProvider>
  );
}
