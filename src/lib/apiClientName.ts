/**
 * Where recordAuditEntry asks which API Client the current write came
 * through (#287, ADR 0024). The answer lives in an AsyncLocalStorage in
 * src/lib/api/clientContext.ts, which registers itself here when the API
 * loads it. audit.ts reads it through this module instead, so modules that
 * the pages' client bundles also reach never import node:async_hooks.
 */
let readApiClient: () => string | undefined = () => undefined;

/** Called once by src/lib/api/clientContext.ts. */
export function registerApiClientReader(read: () => string | undefined): void {
  readApiClient = read;
}

/** The API Client the current write came through, or undefined for a
 * change made in the app's own pages. */
export function currentApiClient(): string | undefined {
  return readApiClient();
}
