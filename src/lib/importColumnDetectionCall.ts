import { generateText, Output } from "ai";
import { z } from "zod";
import {
  DETECTION_INSTRUCTIONS,
  DETECTION_TIMEOUT_MS,
  buildDetectionPrompt,
  detectionModel,
  type RawColumnDetection,
} from "@/lib/importColumnDetection";

const field = z.object({
  column: z.number().int().nullable(),
  confidence: z.number(),
});

const detectionSchema = z.object({
  headerRowIndex: z.number().int(),
  date: field,
  payee: field,
  memo: field,
  amountMode: z.enum(["single", "split"]),
  amountModeConfidence: z.number(),
  amount: field,
  inflow: field,
  outflow: field,
  dateOrder: z.enum(["DMY", "MDY"]).nullable(),
});

/**
 * The AI call behind column detection (#197, docs/adr/0014), shared by File
 * Import and the statement tool (#342). `sample` must already be masked and
 * checked (buildDetectionSample, parseDetectionSample); callers check
 * access first. Resolves null when the model takes longer than
 * DETECTION_TIMEOUT_MS or anything else fails, so the caller falls back to
 * its header-name heuristics.
 */
export async function callColumnDetection(sample: string[][]): Promise<RawColumnDetection | null> {
  try {
    const { output } = await generateText({
      // Small and fast: the whole call has DETECTION_TIMEOUT_MS before the
      // caller falls back to its header heuristics.
      model: detectionModel(process.env),
      output: Output.object({ schema: detectionSchema }),
      system: DETECTION_INSTRUCTIONS,
      prompt: buildDetectionPrompt(sample),
      abortSignal: AbortSignal.timeout(DETECTION_TIMEOUT_MS),
      maxRetries: 0,
    });
    return output;
  } catch (err) {
    console.warn("[import-detection] falling back to heuristics:", err);
    return null;
  }
}
