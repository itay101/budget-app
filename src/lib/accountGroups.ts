import type { AccountType } from "@prisma/client";

/** The sidebar's account groups, YNAB-style (#403), in the order they show. */
const ACCOUNT_GROUPS = ["cash", "credit", "tracking"] as const;
export type AccountGroup = (typeof ACCOUNT_GROUPS)[number];

type Groupable = { type: AccountType; onBudget: boolean; balance: number };

/**
 * Which group an account sits in: off-budget accounts are Tracking, credit
 * cards and lines of credit are Credit, and every other on-budget account
 * (checking, savings, cash, other) is Cash.
 */
export function accountGroup(account: Pick<Groupable, "type" | "onBudget">): AccountGroup {
  if (!account.onBudget) return "tracking";
  if (account.type === "CREDIT_CARD" || account.type === "LINE_OF_CREDIT") return "credit";
  return "cash";
}

/**
 * Open accounts split into the sidebar's groups, each with its total in
 * milliunits. Groups keep the accounts' order; empty groups are left out.
 */
export function groupAccounts<A extends Groupable>(
  accounts: A[],
): { group: AccountGroup; total: number; accounts: A[] }[] {
  return ACCOUNT_GROUPS.map((group) => {
    const members = accounts.filter((a) => accountGroup(a) === group);
    return { group, total: members.reduce((sum, a) => sum + a.balance, 0), accounts: members };
  }).filter((g) => g.accounts.length > 0);
}
