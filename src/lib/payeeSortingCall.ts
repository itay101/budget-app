import { generateText, Output } from "ai";
import { z } from "zod";
import { detectionModel } from "@/lib/importColumnDetection";
import { SPENDING_GROUP_IDS } from "@/lib/spendingGroups";
import { SORT_INSTRUCTIONS, SORT_TIMEOUT_MS, buildSortPrompt } from "@/lib/payeeSorting";

const answerSchema = z.object({
  groups: z.array(z.object({ index: z.number().int(), group: z.enum(SPENDING_GROUP_IDS) })),
});

/**
 * The AI call behind payee sorting (#343, docs/adr/0029), through Vercel AI
 * Gateway on the app's own team, with the same model setting as column
 * detection. `names` must already be checked (parseSortNames); callers
 * check access first. Resolves null on a timeout or any failure, and the
 * payees stay unsorted for the user.
 */
export async function callPayeeSorting(names: string[]): Promise<unknown> {
  try {
    const { output } = await generateText({
      model: detectionModel(process.env),
      output: Output.object({ schema: answerSchema }),
      system: SORT_INSTRUCTIONS,
      prompt: buildSortPrompt(names),
      abortSignal: AbortSignal.timeout(SORT_TIMEOUT_MS),
      maxRetries: 0,
    });
    return output;
  } catch (err) {
    console.warn("[payee-sorting] leaving payees unsorted:", err);
    return null;
  }
}
