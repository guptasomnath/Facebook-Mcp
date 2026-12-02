import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AppError, errorMessage } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Runs a tool's work and converts the outcome into an MCP result:
 *  - success → the returned data as pretty JSON
 *  - AppError → its message (written for the AI to act on), flagged as an error
 *  - anything else → logged, generic message
 */
export async function runTool(toolName: string, work: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const data = await work();
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
  } catch (error) {
    if (error instanceof AppError) {
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
    logger.error({ tool: toolName, error: errorMessage(error) }, 'Unexpected tool error');
    return {
      isError: true,
      content: [{ type: 'text', text: 'Unexpected server error. Check the MCP server logs.' }],
    };
  }
}

// ─── Annotations: tell AI clients which tools only read and which publish ──

export const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  openWorldHint: true,
};

export const PUBLISHES: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

// ─── Input fields shared by several tools ──────────────────────────────────

export const pageField = z
  .string()
  .optional()
  .describe('Page name or Facebook Page ID from list_pages. Omit to use the default page.');

export const scheduleAtField = z.iso
  .datetime({ offset: true })
  .optional()
  .describe(
    'Optional. ISO 8601 date-time with timezone (e.g. "2026-12-24T09:00:00+05:30") to schedule instead of publishing now. Must be at least 10 minutes ahead.',
  );

export const limitField = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(25)
  .describe('How many posts to return (1-100).');

export const afterField = z
  .string()
  .optional()
  .describe('Pagination cursor: pass nextCursor from the previous call to get older posts.');
