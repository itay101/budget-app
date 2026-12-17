import { apiGet } from "@/lib/api/route";

export const dynamic = "force-dynamic";

/** GET /api/v1/user (#278, ADR 0022): the User the token belongs to. */
export const GET = apiGet(async ({ caller }) => ({ user: { id: caller.user.id } }));
