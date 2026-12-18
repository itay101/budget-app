import { NextResponse } from "next/server";
import { UserError } from "@/lib/userError";
import { authenticateApiRequest, type ApiCaller } from "@/lib/api/bearer";
import {
  ApiError,
  badRequest,
  forbiddenScope,
  internalError,
  notFound,
  writeError,
} from "@/lib/api/errors";
import { withApiClient } from "@/lib/api/clientContext";

type RouteContext<P> = { params: Promise<P> };

export type ApiHandlerArgs<P> = {
  caller: ApiCaller;
  params: P;
  searchParams: URLSearchParams;
};

/** The JSON response for an error, in YNAB's shape. A 401 also says how to
 * authenticate, as OAuth bearer resources do. */
export function apiErrorResponse(err: unknown): NextResponse {
  const apiError =
    err instanceof ApiError ? err : err instanceof UserError ? notFound() : null;
  if (!apiError) {
    console.error("REST API request failed", err);
  }
  const error = apiError ?? internalError();
  return NextResponse.json(error.toBody(), {
    status: error.status,
    headers: {
      "Cache-Control": "no-store",
      ...(error.status === 401 ? { "WWW-Authenticate": 'Bearer realm="api"' } : {}),
      ...(error.retryAfterSeconds !== undefined
        ? { "Retry-After": String(error.retryAfterSeconds) }
        : {}),
    },
  });
}

/**
 * A GET route handler for the REST API (#278, ADR 0022): authenticates the
 * bearer token (src/lib/api/bearer.ts) before anything else, then wraps
 * what the handler returns in YNAB's `{"data": …}` envelope. Errors come
 * back in YNAB's error shape; anything unexpected is a 500 with no detail.
 */
export function apiGet<P extends Record<string, string> = Record<string, never>>(
  handler: (args: ApiHandlerArgs<P>) => Promise<unknown>,
) {
  return async function GET(request: Request, context: RouteContext<P>): Promise<NextResponse> {
    try {
      const caller = await authenticateApiRequest(request);
      const params = await context.params;
      const data = await handler({ caller, params, searchParams: new URL(request.url).searchParams });
      return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      return apiErrorResponse(err);
    }
  };
}

/** A write needs a Read and write grant (#287, ADR 0024); a read-only one
 * gets 403, as a YNAB token without write scope does. */
function requireWriteAccess(caller: ApiCaller): void {
  if (caller.grant.access !== "READ_WRITE") throw forbiddenScope();
}

/** The request's JSON body, or 400. */
async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) throw badRequest("The request needs a JSON body");
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest("The request body isn't valid JSON");
  }
}

export type ApiWriteArgs<P> = { caller: ApiCaller; params: P; body: unknown };

/** What a write handler answers: the `data` to send and its status (200
 * unless it says otherwise; YNAB answers 201 for a create and 209 for a
 * bulk update). */
export type ApiWriteResult = { data: unknown; status?: number };

/**
 * A write route handler for the REST API (#287, ADR 0024): authenticates
 * like apiGet, refuses a read-only grant with 403, reads the JSON body
 * (none for DELETE), and runs the handler with the connected app's name
 * set, so every audit entry it writes records which app made the change.
 * The app's refusals answer 404 for "not found" and 400 otherwise.
 */
export function apiWrite<P extends Record<string, string> = Record<string, never>>(
  handler: (args: ApiWriteArgs<P>) => Promise<ApiWriteResult>,
) {
  return async function WRITE(request: Request, context: RouteContext<P>): Promise<NextResponse> {
    try {
      const caller = await authenticateApiRequest(request);
      requireWriteAccess(caller);
      const params = await context.params;
      const body = request.method === "DELETE" ? undefined : await readJsonBody(request);
      const { data, status = 200 } = await withApiClient(caller.grant.clientName, () =>
        handler({ caller, params, body }),
      );
      return NextResponse.json({ data }, { status, headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      return apiErrorResponse(writeError(err));
    }
  };
}

/** Every response's server_knowledge: the time of the request. The API
 * always returns full lists (ADR 0022), so a client's delta request gets
 * everything and a newer number. */
export function serverKnowledge(now: Date = new Date()): number {
  return now.getTime();
}
