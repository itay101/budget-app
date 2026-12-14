import type { ReactNode } from "react";
import { ImportReviewProvider } from "@/components/ImportReview";
import { approveTransactions, unmatchTransaction } from "./importReviewActions";

/**
 * Binds the approve queue's server actions (#272) to ImportReviewProvider
 * once, for both account pages, as AccountFlagsProvider does for flags.
 */
export function AccountImportReviewProvider({ children }: { children: ReactNode }) {
  return (
    <ImportReviewProvider
      approveTransactions={approveTransactions}
      unmatchTransaction={unmatchTransaction}
    >
      {children}
    </ImportReviewProvider>
  );
}
