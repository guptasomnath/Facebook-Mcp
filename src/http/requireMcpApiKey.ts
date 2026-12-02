import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { safeEqual } from '../utils/crypto.js';

/** AI tools must send "Authorization: Bearer <MCP_API_KEY>". */
export function requireMcpApiKey(req: Request, res: Response, next: NextFunction): void {
  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';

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
