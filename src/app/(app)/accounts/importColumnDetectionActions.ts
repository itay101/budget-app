"use server";

import { requireAccountAccess } from "@/lib/authorization";
import { parseDetectionRequest, type RawColumnDetection } from "@/lib/importColumnDetection";
import { callColumnDetection } from "@/lib/importColumnDetectionCall";

/**
 * Asks an AI model, through Vercel AI Gateway, which columns of an import
 * file are the Date/Payee/Memo/amount fields (#197, docs/adr/0014). The
 * caller sends only a masked sample (see buildDetectionSample); the
 * answer is checked against the real file on the client
 * (normalizeDetection).
 *
 * Throws only if the user can't access the account. Resolves null when the feature is off (no Gateway
 * credential, e.g. local dev and e2e), the request is malformed, the model
 * takes longer than DETECTION_TIMEOUT_MS, or anything else fails. File
 * Import then falls back to its header-name heuristics.
 */
export async function detectImportColumns(input: {
  accountId: string;
  sample: string[][];
}): Promise<RawColumnDetection | null> {
  const request = parseDetectionRequest(input, process.env);
  if (!request) return null;
  // Outside the call: an access failure should surface like any other
  // action's, not read as "the model didn't answer".
  await requireAccountAccess(request.accountId);
  return callColumnDetection(request.sample);
}
