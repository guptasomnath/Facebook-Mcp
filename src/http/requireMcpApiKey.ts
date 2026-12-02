import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { safeEqual } from '../utils/crypto.js';

/**
 * AI tools authenticate with MCP_API_KEY in one of two ways:
 * - POST /mcp with header "Authorization: Bearer <MCP_API_KEY>" (Claude Code, Cursor, …)
 * - POST /mcp/<MCP_API_KEY>, for clients that can't send custom headers (ChatGPT)
 */
export function requireMcpApiKey(req: Request, res: Response, next: NextFunction): void {
  const pathKey = req.params?.key;
  const token = typeof pathKey === 'string' ? pathKey : bearerToken(req);

  if (!token || !safeEqual(token, env.MCP_API_KEY)) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: missing or invalid API key' },
      id: null,
    });
    return;
  }
  next();
}

function bearerToken(req: Request): string {
  const header = req.get('authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
}
