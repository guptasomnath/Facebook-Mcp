/**
 * MCP endpoint (Streamable HTTP, stateless).
 * Each request gets a fresh server + transport — simple, and nothing to clean up between requests.
 */
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router, type Request, type Response } from 'express';
import { createMcpServer } from '../../mcp/server.js';
import { errorMessage } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export const mcpRouter = Router();

mcpRouter.post('/', async (req: Request, res: Response) => {
  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless mode
    enableJsonResponse: true, // plain JSON responses instead of an SSE stream
  });

  res.on('close', () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    logger.error({ error: errorMessage(error) }, 'MCP request failed');
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      });
    }
  }
});

// Stateless mode has no server-initiated stream or session to delete.
const methodNotAllowed = (_req: Request, res: Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed' },
    id: null,
  });
};
mcpRouter.get('/', methodNotAllowed);
mcpRouter.delete('/', methodNotAllowed);
