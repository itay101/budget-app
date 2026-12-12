import { formatBudgetMonth } from "@/lib/budgetMonth";

/**
 * Net Worth (#246), as pure math. Each account's balance at the end of
 * each month in range, built from its balance before the range plus the
 * money that moved in each month. Like YNAB's report, an account counts
 * as an asset in a month when its balance is above zero and as a debt
 * when below, so no account type has to be tracked. Net worth is assets
 * plus debts. Integer milliunits throughout (AGENTS.md).
 */

export type NetWorthAccountMeta = {
  id: string;
  name: string;
  onBudget: boolean;
  closed: boolean;
};

export type NetWorthRow = {
  accountId: string;
  date: Date;
  /** Milliunits. Positive = money in. */
  amount: number;
};

export type NetWorthAccount = NetWorthAccountMeta & {
  /** Balance at the end of each month in range. */
  balances: number[];
};

export type NetWorthReport = {
  /** `YYYY-MM`, oldest first. */
  months: string[];
  /** Largest last balance first; an account at zero before and all through the range is left out. */
  accounts: NetWorthAccount[];
  /** Sum of the balances above zero, per month. */
  assets: number[];
  /** Sum of the balances below zero, per month (zero or negative). */
  debts: number[];
  /** Assets plus debts, per month. */
  netWorth: number[];
  /** Net worth at the end of the month before the range. */
  startingNetWorth: number;
  /** Last month's net worth minus the starting net worth. */
  change: number;
};

function balancesFor(opening: number, monthly: number[]): number[] {
  let running = opening;
  return monthly.map((moved) => (running += moved));
}

export function buildNetWorthReport({
  months,
  accounts,
  openingByAccount,
  rows,
}: {
  months: string[];
  accounts: NetWorthAccountMeta[];
  /** Each account's balance before the first month; a missing account starts at zero. */
  openingByAccount: Map<string, number>;
  rows: NetWorthRow[];
}): NetWorthReport {
  const monthIndex = new Map(months.map((m, i) => [m, i]));
  const movedByAccount = new Map(accounts.map((a) => [a.id, months.map(() => 0)]));
  for (const row of rows) {
    const index = monthIndex.get(formatBudgetMonth(row.date));
    const moved = movedByAccount.get(row.accountId);
    // A row outside the range, or for an account that isn't listed, is skipped.
    if (index === undefined || moved === undefined) continue;
    moved[index] += row.amount;
  }

  const all: NetWorthAccount[] = accounts.map((meta) => ({
    ...meta,
    balances: balancesFor(openingByAccount.get(meta.id) ?? 0, movedByAccount.get(meta.id)!),
  }));

  const assets = months.map((_, i) => all.reduce((sum, a) => sum + Math.max(0, a.balances[i]), 0));
  const debts = months.map((_, i) => all.reduce((sum, a) => sum + Math.min(0, a.balances[i]), 0));
  const netWorth = months.map((_, i) => assets[i] + debts[i]);
  const startingNetWorth = accounts.reduce((sum, a) => sum + (openingByAccount.get(a.id) ?? 0), 0);
  const last = months.length - 1;

  const shown = all
    // An account closed out during the range stays, since its money is in the change.
    .filter((a) => (openingByAccount.get(a.id) ?? 0) !== 0 || a.balances.some((b) => b !== 0))
    .sort((a, b) => (last < 0 ? 0 : b.balances[last] - a.balances[last]) || a.name.localeCompare(b.name));

  return {
    months,
    accounts: shown,
    assets,
    debts,
    netWorth,
    startingNetWorth,
    change: last < 0 ? 0 : netWorth[last] - startingNetWorth,
  };
}
