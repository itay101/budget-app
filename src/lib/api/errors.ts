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

/** The same answer whether the thing doesn't exist or isn't the user's to
 * see, as requireBudgetAccess does. */
export function notFound(detail = "Resource not found"): ApiError {
  return new ApiError(404, "404.2", "resource_not_found", detail);
}

export function internalError(): ApiError {
  return new ApiError(500, "500", "internal_server_error", "Internal server error");
}
