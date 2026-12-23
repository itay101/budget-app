import { ImportFileReadError, readImportFile, type ImportFileErrorCode } from "@/lib/spreadsheet";
import {
  DETECTION_TIMEOUT_MS,
  buildDetectionSample,
  normalizeDetection,
  type ColumnDetection,
  type RawColumnDetection,
} from "@/lib/importColumnDetection";

const CLIENT_DETECTION_TIMEOUT_MS = DETECTION_TIMEOUT_MS + 2000;

/**
 * Reads the chosen file in the browser (docs/adr/0028). Resolves the table,
 * or the reason it can't be used: a File Import error code, or
 * "unreadable" for anything else. Unlike File Import, a failure is never
 * reported with the file attached.
 */
export async function loadStatementFile(
  file: File,
): Promise<{ table: string[][] } | { error: ImportFileErrorCode | "unreadable" }> {
  try {
    const table = await readImportFile(file);
    return table.length < 2 ? { error: "tooShort" } : { table };
  } catch (err) {
    return { error: err instanceof ImportFileReadError ? err.code : "unreadable" };
  }
}

/**
 * Column detection on the masked sample (docs/adr/0014), giving up after
 * the client timeout. Resolves null on any failure, so detection can only
 * delay the mapping step, never block it.
 */
export function detectWithTimeout(
  table: string[][],
  detect: (sample: string[][]) => Promise<RawColumnDetection | null>,
): Promise<ColumnDetection | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), CLIENT_DETECTION_TIMEOUT_MS));
  const request = detect(buildDetectionSample(table))
    .then((raw) => normalizeDetection(raw, table))
    .catch(() => null);
  return Promise.race([request, timeout]);
}
