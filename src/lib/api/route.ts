import { NextResponse } from "next/server";
import { UserError } from "@/lib/userError";
import { authenticateApiRequest, type ApiCaller } from "@/lib/api/bearer";
import { ApiError, internalError, notFound } from "@/lib/api/errors";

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

/** Every response's server_knowledge: the time of the request. The API
 * always returns full lists (ADR 0022), so a client's delta request gets
 * everything and a newer number. */
export function serverKnowledge(now: Date = new Date()): number {
  return now.getTime();
}
