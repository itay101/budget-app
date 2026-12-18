import { AsyncLocalStorage } from "node:async_hooks";
import { currentApiClient, registerApiClientReader } from "@/lib/apiClientName";

/**
 * Which API Client a write came through (#287, ADR 0024). The REST API and
 * the MCP server run each write inside withApiClient, and recordAuditEntry
 * reads it through src/lib/apiClientName.ts, so every AuditEntry that write
 * makes says which connected app made the change. The app's own pages never
 * set it, so their entries say nothing. Only server code under src/lib/api
 * imports this module: it uses node:async_hooks, which a browser bundle
 * can't hold.
 */
const apiClientStore = new AsyncLocalStorage<string>();
registerApiClientReader(() => apiClientStore.getStore());

/** Runs `fn` with `clientName` as the API Client for every audit entry it
 * records. */
export function withApiClient<T>(clientName: string, fn: () => Promise<T>): Promise<T> {
  return apiClientStore.run(clientName, fn);
}

export { currentApiClient };
