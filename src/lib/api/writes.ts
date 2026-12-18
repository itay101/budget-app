/**
 * The REST API's writes (#287, ADR 0024). Each request is checked against
 * the plan in its path first (every account, category and payee it names
 * has to be in that plan, else 404), and then carried out by the same
 * functions the app's own pages call (#286), so the API keeps the app's
 * rules for transfers, splits, reconciled rows and balances. The MCP
 * server's write tools call these too.
 *
 * Bulk requests check every item before changing anything, then save the
 * items one after another. An item can still be refused by the app's own
 * rules while saving (a split whose lines don't add up, say); the items
 * before it stay saved, and the error names the item.
 */
import type { Budget, User } from "@prisma/client";
import { ApiError, badRequest, notFound, writeError } from "@/lib/api/errors";
import { formatBudgetMonth } from "@/lib/budgetMonth";
import { parseApiMonth } from "@/lib/api/params";
import {
  findMonthCategory,
  loadPlanMonth,
  loadTransactions,
  requireInPlan,
  resolvePlan,
} from "@/lib/api/planData";
import type {
  NewTransactionFields,
  SubtransactionInput,
  TransactionFields,
  TransactionUpdate,
} from "@/lib/api/writeInput";
import { prisma } from "@/lib/prisma";
import type { SplitLine } from "@/lib/splitLines";
import { parseTransferPayeeName } from "@/lib/transfers";
import {
  approveTransactionsAs,
  createTransactionAs,
  deleteTransactionAs,
  setTransactionsClearedAs,
  setTransactionsFlagAs,
  updateTransactionAs,
} from "@/app/(app)/accounts/transactionWrites";
import { saveSplitTransactionAs } from "@/app/(app)/accounts/splitWrites";
import { setAssignedAs } from "@/app/(app)/budget/assignWrites";

type ApiTransaction = Awaited<ReturnType<typeof loadTransactions>>[number];

/** Names the bulk item an error came from, so a client knows which one
 * was refused and that the ones before it were saved. */
async function forItem<T>(label: string | null, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const mapped = writeError(err);
    if (label && mapped instanceof ApiError) {
      throw new ApiError(mapped.status, mapped.id, mapped.errorName, `${label}: ${mapped.detail}`);
    }
    throw mapped;
  }
}

/** The payee name the app's write functions take: a Payee's name for
 * `payee_id`, else `payee_name` ("Transfer: <account>" for a transfer),
 * "" for none, or undefined when the request names no payee. */
async function payeeNameFor(budgetId: string, fields: TransactionFields): Promise<string | undefined> {
  if (fields.payeeId) {
    const payee = await prisma.payee.findFirst({
      where: { id: fields.payeeId, budgetId },
      select: { name: true },
    });
    if (!payee) throw notFound("Payee not found");
    return payee.name;
  }
  if (fields.payeeId === null && fields.payeeName === undefined) return "";
  if (fields.payeeName !== undefined) return fields.payeeName ?? "";
  return undefined;
}

/** A split's lines as the app saves them: a "Transfer: <account>" payee
 * becomes that account; any other payee on a line is refused, since a
 * line carries no payee of its own (ADR 0016). */
async function splitLinesFor(budgetId: string, lines: SubtransactionInput[]): Promise<SplitLine[]> {
  return Promise.all(
    lines.map(async (line, i) => {
      let transferAccountId: string | null = null;
      if (line.payeeName) {
        const accountName = parseTransferPayeeName(line.payeeName);
        if (!accountName) {
          throw badRequest(
            `subtransactions[${i}].payee_name can only be "Transfer: <account>": a split's payee goes on the transaction`,
          );
        }
        const account = await prisma.account.findFirst({
          where: { budgetId, name: accountName, closed: false },
          select: { id: true },
        });
        if (!account) throw notFound("Transfer account not found");
        transferAccountId = account.id;
      }
      if (line.categoryId) await requireInPlan(budgetId, "category", line.categoryId);
      return { categoryId: line.categoryId, transferAccountId, memo: line.memo, amount: line.amount };
    }),
  );
}

/** Checks that every id a request names is in the plan. */
async function checkIdsInPlan(budgetId: string, fields: TransactionFields): Promise<void> {
  if (fields.accountId) await requireInPlan(budgetId, "account", fields.accountId);
  if (fields.categoryId) await requireInPlan(budgetId, "category", fields.categoryId);
}

/** Cleared, approved and flag: each its own write, after the row exists. */
async function applyStatus(user: User, transactionId: string, fields: TransactionFields): Promise<void> {
  if (fields.cleared) await setTransactionsClearedAs(user, [transactionId], fields.cleared);
  if (fields.approved) await approveTransactionsAs(user, [transactionId]);
  if (fields.flag !== undefined) await setTransactionsFlagAs(user, [transactionId], fields.flag);
}

type PreparedNew = {
  fields: NewTransactionFields;
  payeeName: string;
  lines: SplitLine[] | null;
};

async function prepareNew(budgetId: string, fields: NewTransactionFields): Promise<PreparedNew> {
  await checkIdsInPlan(budgetId, fields);
  return {
    fields,
    payeeName: (await payeeNameFor(budgetId, fields)) ?? "",
    lines: fields.subtransactions ? await splitLinesFor(budgetId, fields.subtransactions) : null,
  };
}

async function saveNew(user: User, { fields, payeeName, lines }: PreparedNew): Promise<string> {
  const { transactionId } = lines
    ? await saveSplitTransactionAs(
        user,
        { accountId: fields.accountId },
        { date: fields.date, payeeName, memo: fields.memo ?? null, amount: fields.amount, lines },
      )
    : await createTransactionAs(user, {
        accountId: fields.accountId,
        date: fields.date,
        payeeName,
        categoryId: fields.categoryId ?? null,
        memo: fields.memo ?? null,
        amount: fields.amount,
        linkTransactionId: null,
      });
  await applyStatus(user, transactionId, fields);
  return transactionId;
}

/** Creates the transactions, in order, and returns their ids. */
export async function createTransactions(
  user: User,
  plan: Budget,
  transactions: NewTransactionFields[],
): Promise<string[]> {
  const label = (i: number) => (transactions.length > 1 ? `transactions[${i}]` : null);
  const prepared: PreparedNew[] = [];
  for (const [i, fields] of transactions.entries()) {
    prepared.push(await forItem(label(i), () => prepareNew(plan.id, fields)));
  }
  const ids: string[] = [];
  for (const [i, item] of prepared.entries()) {
    ids.push(await forItem(label(i), () => saveNew(user, item)));
  }
  return ids;
}

/** One transaction of the plan as the API shows it, or 404. A split's
 * line isn't a transaction of its own. */
export async function loadPlanTransaction(budgetId: string, transactionId: string): Promise<ApiTransaction> {
  const [transaction] = await loadTransactions(budgetId, { transactionId });
  if (!transaction) throw notFound("Transaction not found");
  return transaction;
}

type PreparedUpdate = {
  current: ApiTransaction;
  fields: TransactionFields;
  payeeName: string | undefined;
  lines: SplitLine[] | null;
};

async function prepareUpdate(budgetId: string, { id, fields }: TransactionUpdate): Promise<PreparedUpdate> {
  const current = await loadPlanTransaction(budgetId, id);
  if (fields.accountId && fields.accountId !== current.account_id) {
    throw badRequest(
      "account_id can't change: delete the transaction and create it in the other account",
    );
  }
  if (fields.cleared && current.cleared === "reconciled" && fields.cleared !== "CLEARED") {
    throw badRequest("This transaction is reconciled. Un-reconcile it in the app to change its cleared status.");
  }
  await checkIdsInPlan(budgetId, fields);
  return {
    current,
    fields,
    payeeName: await payeeNameFor(budgetId, fields),
    lines: fields.subtransactions ? await splitLinesFor(budgetId, fields.subtransactions) : null,
  };
}

async function saveUpdate(user: User, { current, fields, payeeName, lines }: PreparedUpdate): Promise<void> {
  if (lines) {
    // A split is saved whole: what the request leaves out comes from the
    // transaction as it is.
    await saveSplitTransactionAs(
      user,
      { transactionId: current.id },
      {
        date: fields.date ?? new Date(`${current.date}T00:00:00Z`),
        payeeName: payeeName ?? current.payee_name ?? "",
        memo: fields.memo !== undefined ? fields.memo : current.memo,
        amount: fields.amount ?? current.amount,
        lines,
      },
    );
  } else {
    await updateTransactionAs(user, {
      transactionId: current.id,
      date: fields.date,
      payeeName,
      categoryId: fields.categoryId,
      memo: fields.memo,
      amount: fields.amount,
      // Naming another payee for a Transfer is the API's way of saying
      // "unlink it"; there's no dialog to confirm it in.
      confirmUnlink: true,
    });
  }
  await applyStatus(user, current.id, fields);
}

/** Updates the transactions, in order, and returns their ids. */
export async function updateTransactions(
  user: User,
  plan: Budget,
  updates: TransactionUpdate[],
): Promise<string[]> {
  const label = (i: number) => (updates.length > 1 ? `transactions[${i}]` : null);
  const prepared: PreparedUpdate[] = [];
  for (const [i, update] of updates.entries()) {
    prepared.push(await forItem(label(i), () => prepareUpdate(plan.id, update)));
  }
  for (const [i, item] of prepared.entries()) {
    await forItem(label(i), () => saveUpdate(user, item));
  }
  return updates.map((u) => u.id);
}

/** Deletes one transaction (a Transfer's twin and a split's lines go with
 * it) and returns it as it was, marked deleted, as YNAB answers. */
export async function deleteTransaction(user: User, plan: Budget, transactionId: string) {
  const current = await loadPlanTransaction(plan.id, transactionId);
  await forItem(null, () => deleteTransactionAs(user, transactionId));
  return { ...current, deleted: true };
}

/** The plan's transactions with these ids, in this order. */
export async function loadTransactionsById(budgetId: string, ids: string[]): Promise<ApiTransaction[]> {
  const rows = await Promise.all(ids.map((id) => loadTransactions(budgetId, { transactionId: id })));
  return rows.flat();
}

/** Sets what's assigned to a category in a month and returns the
 * category's figures for that month. */
export async function assignToCategory(
  user: User,
  planId: string,
  monthParam: string,
  categoryId: string,
  budgeted: number,
) {
  const plan = await resolvePlan(user, planId);
  await requireInPlan(plan.id, "category", categoryId);
  const month = formatBudgetMonth(parseApiMonth(monthParam));
  await forItem(null, () => setAssignedAs(user, { categoryId, month, budgeted }));
  return findMonthCategory(await loadPlanMonth(user, plan.id, month), categoryId);
}
