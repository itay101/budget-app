/**
 * What the MCP server's read and write tools share (#282, #288): the
 * common input fields and the wrapper that turns a tool's result, or an
 * ApiError it throws, into a tool answer.
 */
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";

export const budgetId = z
  .string()
  .optional()
  .describe("The budget's id from list_budgets. Leave it out for the default budget.");

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "a date like 2026-12-01");

export const budgetMonth = z
  .string()
  .regex(/^\d{4}-\d{2}$/, "a month like 2026-12");

function json(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

/** Runs a tool, answering an ApiError (not found, bad input) as a tool
 * error the assistant can read, not a protocol error. */
export async function answer(run: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return json(await run());
  } catch (err) {
    if (err instanceof ApiError) {
      return { isError: true, content: [{ type: "text", text: err.detail }] };
    }
    throw err;
  }
}
