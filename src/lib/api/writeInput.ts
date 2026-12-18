/**
 * Reading the REST API's write bodies (#287, ADR 0024), in YNAB's
 * SaveTransaction shape: snake_case fields, amounts in integer milliunits,
 * dates as YYYY-MM-DD. Pure, so each rule is unit tested; anything
 * malformed is a 400 that names the field.
 */
import type { FlagColor } from "@prisma/client";
import { badRequest } from "@/lib/api/errors";
import { parseIsoDate } from "@/lib/budgetMonth";
import { FLAG_COLORS } from "@/lib/flags";

/** The most transactions one bulk request may create or update, so a
 * request finishes well inside a serverless function's time limit. */
export const MAX_BULK_TRANSACTIONS = 100;

/** YNAB's own limits on these fields. */
const MEMO_MAX = 500;
const PAYEE_NAME_MAX = 200;

type Body = Record<string, unknown>;

export type SubtransactionInput = {
  amount: number;
  categoryId: string | null;
  memo: string | null;
  /** Only a "Transfer: <account>" name: a split's line carries no payee of
   * its own (ADR 0016). */
  payeeName: string | null;
};

/** The fields a request sets; a field left out stays as it is. */
export type TransactionFields = {
  accountId?: string;
  date?: Date;
  amount?: number;
  payeeId?: string | null;
  payeeName?: string | null;
  categoryId?: string | null;
  memo?: string | null;
  cleared?: "CLEARED" | "UNCLEARED";
  /** Only ever true: the API approves, it doesn't unapprove. */
  approved?: true;
  flag?: FlagColor | null;
  subtransactions?: SubtransactionInput[];
};

export type NewTransactionFields = TransactionFields & {
  accountId: string;
  date: Date;
  amount: number;
};

export type TransactionUpdate = { id: string; fields: TransactionFields };

function asObject(value: unknown, what: string): Body {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw badRequest(`${what} must be an object`);
  }
  return value as Body;
}

function has(body: Body, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
}

function idField(body: Body, key: string, what: string): string | null | undefined {
  if (!has(body, key)) return undefined;
  const value = body[key];
  if (value === null) return null;
  if (typeof value !== "string" || value.trim() === "") {
    throw badRequest(`${what}.${key} must be an id or null`);
  }
  return value;
}

function textField(body: Body, key: string, what: string, max: number): string | null | undefined {
  if (!has(body, key)) return undefined;
  const value = body[key];
  if (value === null) return null;
  if (typeof value !== "string") throw badRequest(`${what}.${key} must be text or null`);
  const text = value.trim();
  if (text.length > max) throw badRequest(`${what}.${key} must be at most ${max} characters`);
  return text === "" ? null : text;
}

function amountField(body: Body, key: string, what: string): number | undefined {
  if (!has(body, key)) return undefined;
  const value = body[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw badRequest(`${what}.${key} must be a whole number of milliunits (1000 = 1.00)`);
  }
  return value;
}

function dateField(body: Body, what: string): Date | undefined {
  if (!has(body, "date")) return undefined;
  const date = typeof body.date === "string" ? parseIsoDate(body.date) : null;
  if (!date) throw badRequest(`${what}.date must be a date like 2026-12-18`);
  return date;
}

function clearedField(body: Body, what: string): "CLEARED" | "UNCLEARED" | undefined {
  if (!has(body, "cleared")) return undefined;
  if (body.cleared === "cleared") return "CLEARED";
  if (body.cleared === "uncleared") return "UNCLEARED";
  if (body.cleared === "reconciled") {
    throw badRequest(`${what}.cleared can't be 'reconciled': reconcile the account in the app`);
  }
  throw badRequest(`${what}.cleared must be 'cleared' or 'uncleared'`);
}

function approvedField(body: Body, what: string): true | undefined {
  if (!has(body, "approved")) return undefined;
  if (body.approved === true) return true;
  if (body.approved === false) {
    throw badRequest(`${what}.approved can only be true: the API approves transactions but doesn't unapprove them`);
  }
  throw badRequest(`${what}.approved must be true`);
}

function flagField(body: Body, what: string): FlagColor | null | undefined {
  if (!has(body, "flag_color")) return undefined;
  const value = body.flag_color;
  if (value === null || value === "") return null;
  const upper = typeof value === "string" ? value.toUpperCase() : "";
  if (!(FLAG_COLORS as readonly string[]).includes(upper)) {
    throw badRequest(`${what}.flag_color must be red, orange, yellow, green, blue, purple or null`);
  }
  return upper as FlagColor;
}

function readSubtransaction(raw: unknown, what: string): SubtransactionInput {
  const body = asObject(raw, what);
  const amount = amountField(body, "amount", what);
  if (amount === undefined) throw badRequest(`${what}.amount is required`);
  if (has(body, "payee_id") && body.payee_id !== null) {
    throw badRequest(`${what}.payee_id isn't supported: a split's payee goes on the transaction`);
  }
  return {
    amount,
    categoryId: idField(body, "category_id", what) ?? null,
    memo: textField(body, "memo", what, MEMO_MAX) ?? null,
    payeeName: textField(body, "payee_name", what, PAYEE_NAME_MAX) ?? null,
  };
}

function subtransactionsField(body: Body, what: string): SubtransactionInput[] | undefined {
  if (!has(body, "subtransactions")) return undefined;
  const value = body.subtransactions;
  if (!Array.isArray(value)) throw badRequest(`${what}.subtransactions must be a list`);
  // YNAB sends an empty list for a transaction that isn't split.
  if (value.length === 0) return undefined;
  return value.map((line, i) => readSubtransaction(line, `${what}.subtransactions[${i}]`));
}

/** Every SaveTransaction field a request sent, checked for type and
 * format. Whether the ids are in the plan is checked later, against the
 * database. */
function readTransactionFields(raw: unknown, what: string): TransactionFields {
  const body = asObject(raw, what);
  if (has(body, "import_id") && body.import_id !== null) {
    throw badRequest(`${what}.import_id isn't supported yet`);
  }
  const fields: TransactionFields = {
    accountId: idField(body, "account_id", what) ?? undefined,
    date: dateField(body, what),
    amount: amountField(body, "amount", what),
    payeeId: idField(body, "payee_id", what),
    payeeName: textField(body, "payee_name", what, PAYEE_NAME_MAX),
    categoryId: idField(body, "category_id", what),
    memo: textField(body, "memo", what, MEMO_MAX),
    cleared: clearedField(body, what),
    approved: approvedField(body, what),
    flag: flagField(body, what),
    subtransactions: subtransactionsField(body, what),
  };
  if (fields.subtransactions && fields.categoryId) {
    throw badRequest(`${what} can't have both a category_id and subtransactions: a split's categories go on its lines`);
  }
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as TransactionFields;
}

function readNewTransaction(raw: unknown, what: string): NewTransactionFields {
  const fields = readTransactionFields(raw, what);
  for (const [key, value] of [
    ["account_id", fields.accountId],
    ["date", fields.date],
    ["amount", fields.amount],
  ] as const) {
    if (value === undefined) throw badRequest(`${what}.${key} is required`);
  }
  return fields as NewTransactionFields;
}

function bulkList(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw badRequest(`${what} must be a list of at least one transaction`);
  }
  if (value.length > MAX_BULK_TRANSACTIONS) {
    throw badRequest(`${what} can hold at most ${MAX_BULK_TRANSACTIONS} transactions`);
  }
  return value;
}

/** POST /transactions takes one `transaction` or a `transactions` list,
 * as YNAB does. `bulk` says which, since the answer differs. */
export function readCreateBody(raw: unknown): { bulk: boolean; transactions: NewTransactionFields[] } {
  const body = asObject(raw, "The request body");
  const single = has(body, "transaction");
  const bulk = has(body, "transactions");
  if (single === bulk) {
    throw badRequest("Send either 'transaction' or 'transactions'");
  }
  if (single) return { bulk: false, transactions: [readNewTransaction(body.transaction, "transaction")] };
  const list = bulkList(body.transactions, "transactions");
  return { bulk: true, transactions: list.map((t, i) => readNewTransaction(t, `transactions[${i}]`)) };
}

/** PUT /transactions/{id} takes `{"transaction": {…}}`. */
export function readUpdateBody(raw: unknown): TransactionFields {
  const body = asObject(raw, "The request body");
  if (!has(body, "transaction")) throw badRequest("transaction is required");
  return readTransactionFields(body.transaction, "transaction");
}

/** PATCH /transactions takes `{"transactions": [{"id": …, …}]}`. YNAB also
 * finds rows by `import_id`, which the app doesn't keep. */
export function readBulkUpdateBody(raw: unknown): TransactionUpdate[] {
  const body = asObject(raw, "The request body");
  const list = bulkList(body.transactions, "transactions");
  const updates = list.map((item, i) => {
    const what = `transactions[${i}]`;
    const id = idField(asObject(item, what), "id", what);
    if (!id) throw badRequest(`${what}.id is required`);
    return { id, fields: readTransactionFields(item, what) };
  });
  if (new Set(updates.map((u) => u.id)).size !== updates.length) {
    throw badRequest("transactions lists the same id more than once");
  }
  return updates;
}

/** PATCH /months/{month}/categories/{id} takes
 * `{"category": {"budgeted": <milliunits>}}`. */
export function readAssignBody(raw: unknown): number {
  const body = asObject(raw, "The request body");
  const category = asObject(body.category, "category");
  const budgeted = amountField(category, "budgeted", "category");
  if (budgeted === undefined) throw badRequest("category.budgeted is required");
  return budgeted;
}
