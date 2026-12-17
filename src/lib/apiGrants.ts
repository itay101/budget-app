/**
 * API Grants (#278, ADR 0022): what one User let one API Client do. The
 * consent page writes them, the Connected apps page lists and revokes
 * them, and every REST API request needs one (src/lib/api/bearer.ts).
 */
import type { ApiAccess, ApiGrant } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const API_ACCESS_LEVELS: readonly ApiAccess[] = ["READ", "READ_WRITE"];

/** A form's access choice, or null when it isn't one of the two levels. */
export function parseApiAccess(value: FormDataEntryValue | null): ApiAccess | null {
  return API_ACCESS_LEVELS.find((level) => level === value) ?? null;
}

/** Records the User's choice for a client, replacing an earlier one. */
export async function saveApiGrant(
  userId: string,
  client: { id: string; name: string },
  access: ApiAccess,
): Promise<ApiGrant> {
  return prisma.apiGrant.upsert({
    where: { userId_clientId: { userId, clientId: client.id } },
    create: { userId, clientId: client.id, clientName: client.name, access },
    update: { clientName: client.name, access },
  });
}

export async function deleteApiGrant(userId: string, clientId: string): Promise<void> {
  await prisma.apiGrant.deleteMany({ where: { userId, clientId } });
}

/** One row of the Connected apps page. `access` is null for a client
 * Supabase still lists as consented but the app has no grant for (a
 * revoke Supabase didn't finish, or consent given outside the consent
 * page): it can't use the API until it's disconnected and approved again. */
export type ConnectedApp = {
  clientId: string;
  name: string;
  access: ApiAccess | null;
  connectedAt: Date;
};

/** The app's grants, plus any client Supabase lists that has none, newest
 * first. */
export function connectedAppsFrom(
  grants: readonly Pick<ApiGrant, "clientId" | "clientName" | "access" | "createdAt">[],
  supabaseGrants: readonly { client: { id: string; name: string }; granted_at: string }[],
): ConnectedApp[] {
  const apps: ConnectedApp[] = grants.map((grant) => ({
    clientId: grant.clientId,
    name: grant.clientName,
    access: grant.access,
    connectedAt: grant.createdAt,
  }));
  const known = new Set(apps.map((app) => app.clientId));
  for (const grant of supabaseGrants) {
    if (known.has(grant.client.id)) continue;
    known.add(grant.client.id);
    apps.push({
      clientId: grant.client.id,
      name: grant.client.name,
      access: null,
      connectedAt: new Date(grant.granted_at),
    });
  }
  return apps.sort((a, b) => b.connectedAt.getTime() - a.connectedAt.getTime());
}

export async function listApiGrants(userId: string) {
  return prisma.apiGrant.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
}
