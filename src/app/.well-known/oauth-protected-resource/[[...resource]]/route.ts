import { protectedResourceMetadata, requestOrigin } from "@/lib/mcp/discovery";

/**
 * Protected resource metadata (RFC 9728) for the MCP endpoint (#282,
 * ADR 0023). Served at the well-known path with and without the resource's
 * path after it, since clients try both. It names Supabase's OAuth server
 * as the place to sign in.
 */
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  return Response.json(
    protectedResourceMetadata(requestOrigin(request.url), process.env.NEXT_PUBLIC_SUPABASE_URL!),
    { headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" } },
  );
}
