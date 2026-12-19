import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateApiRequest, type ApiCaller } from "@/lib/api/bearer";
import { ApiError } from "@/lib/api/errors";
import { mcpWwwAuthenticate, requestOrigin } from "@/lib/mcp/discovery";
import { createBudgetMcpServer } from "@/lib/mcp/server";

/**
 * The budget app's MCP endpoint (#282, ADR 0023): Streamable HTTP, without
 * sessions, so each request builds its own server and the endpoint runs as
 * an ordinary serverless function. It takes the same bearer tokens as the
 * REST API (src/lib/api/bearer.ts); without one, the 401 points the client
 * at the protected resource metadata, where its sign-in starts.
 */
export const dynamic = "force-dynamic";

function unauthorizedResponse(request: Request): Response {
  return Response.json(
    { error: "unauthorized", error_description: "Sign in to the budget app to use this server." },
    {
      status: 401,
      headers: {
        "Cache-Control": "no-store",
        "WWW-Authenticate": mcpWwwAuthenticate(requestOrigin(request.url)),
      },
    },
  );
}

/** The answer when the bearer check refuses a request or fails. */
function authFailureResponse(request: Request, err: unknown): Response {
  const status = err instanceof ApiError ? err.status : 500;
  if (status === 401) return unauthorizedResponse(request);
  if (status === 429) {
    const limited = err as ApiError;
    return Response.json(limited.toBody(), {
      status: 429,
      headers: { "Cache-Control": "no-store", "Retry-After": String(limited.retryAfterSeconds ?? 60) },
    });
  }
  console.error("MCP request failed", err);
  return Response.json({ error: "server_error" }, { status: 500, headers: { "Cache-Control": "no-store" } });
}

async function handle(request: Request): Promise<Response> {
  let caller: ApiCaller;
  try {
    caller = await authenticateApiRequest(request);
  } catch (err) {
    return authFailureResponse(request, err);
  }

  const server = createBudgetMcpServer(caller);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * GET and DELETE. Without sessions the server never pushes a message, so a
 * GET stream would stay open and empty until the function timed out, and a
 * client would reopen it again and again, each time counting against the
 * app's hourly allowance. The Streamable HTTP spec has a server that offers
 * no stream answer GET with 405, and one without sessions answer DELETE the
 * same way; clients then stop asking. Answered before the bearer check, so
 * it costs no database call and no request from the allowance.
 */
function methodNotAllowed(): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed: this server only takes POST." }, id: null },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } },
  );
}

export async function GET(): Promise<Response> {
  return methodNotAllowed();
}

export { handle as POST, methodNotAllowed as DELETE };
