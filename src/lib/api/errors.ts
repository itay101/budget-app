import { UserError } from "@/lib/userError";

/**
 * Errors the REST API answers with, in YNAB's shape (#278, ADR 0022):
 * `{"error": {"id", "name", "detail"}}` with the matching HTTP status.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly id: string,
    readonly errorName: string,
    readonly detail: string,
    /** Seconds until the request may be tried again, sent as Retry-After
     * with a 429. */
    readonly retryAfterSeconds?: number,
  ) {
    super(detail);
    this.name = "ApiError";
  }

  toBody() {
    return { error: { id: this.id, name: this.errorName, detail: this.detail } };
  }
}

export function badRequest(detail: string): ApiError {
  return new ApiError(400, "400", "bad_request", detail);
}

export function unauthorized(detail = "Unauthorized"): ApiError {
  return new ApiError(401, "401", "unauthorized", detail);
}

/** A token whose API Grant is read-only asked to change something (#287,
 * ADR 0024). YNAB answers a scope that doesn't allow the request this way. */
export function forbiddenScope(
  detail = "This app was connected with read-only access. Reconnect it with read and write access to make changes.",
): ApiError {
  return new ApiError(403, "403.3", "unauthorized_scope", detail);
}

/** The connected app made more than its hourly allowance of requests
 * (#287, ADR 0024), as YNAB answers its own rate limit. */
export function tooManyRequests(retryAfterSeconds: number): ApiError {
  return new ApiError(
    429,
    "429",
    "too_many_requests",
    "Too many requests. This app can make 200 requests an hour.",
    retryAfterSeconds,
  );
}

/** The same answer whether the thing doesn't exist or isn't the user's to
 * see, as requireBudgetAccess does. */
export function notFound(detail = "Resource not found"): ApiError {
  return new ApiError(404, "404.2", "resource_not_found", detail);
}

export function internalError(): ApiError {
  return new ApiError(500, "500", "internal_server_error", "Internal server error");
}

/** The app's refusals that mean "no such thing here": 404, as for reads.
 * Every other refusal is a 400 with the app's own English message. */
const NOT_FOUND_KEYS = new Set<string>([
  "budgetNotFound",
  "accountNotFound",
  "transactionNotFound",
  "categoryNotFound",
  "categoryGroupNotFound",
  "payeeNotFound",
  "transferAccountNotFound",
]);

/** An error from a write, as the API answers it. */
export function writeError(err: unknown): unknown {
  if (err instanceof UserError) {
    return NOT_FOUND_KEYS.has(err.key) ? notFound(err.message) : badRequest(err.message);
  }
  return err;
}
