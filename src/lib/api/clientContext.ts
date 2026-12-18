import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Which API Client a write came through (#287, ADR 0024). The REST API and
 * the MCP server run each write inside withApiClient, and recordAuditEntry
 * reads it, so every AuditEntry that write makes says which connected app
 * made the change. The app's own pages never set it, so their entries say
 * nothing.
 */
const apiClientStore = new AsyncLocalStorage<string>();

/** Runs `fn` with `clientName` as the API Client for every audit entry it
 * records. */
export function withApiClient<T>(clientName: string, fn: () => Promise<T>): Promise<T> {
  return apiClientStore.run(clientName, fn);
}

/** The API Client the current write came through, or undefined for a
 * change made in the app's own pages. */
export function currentApiClient(): string | undefined {
  return apiClientStore.getStore();
}
