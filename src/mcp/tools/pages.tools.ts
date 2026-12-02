import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getPublishStatus } from '../../services/jobs.service.js';
import { listPagesForAi } from '../../services/pages.service.js';
import { READ_ONLY, runTool } from '../toolHelpers.js';

export function registerPageTools(server: McpServer): void {
  server.registerTool(
    'list_pages',
    {
      title: 'List Facebook Pages',
      description:
        'Lists the Facebook Pages you are allowed to use, which one is the default, and the linked Instagram account of each. Call this first when unsure which page to use.',
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () => runTool('list_pages', () => listPagesForAi()),
  );

  server.registerTool(
    'get_publish_status',
    {
      title: 'Get publish status',
      description:
        'Checks a publish job returned by a publishing tool. Use it when a post came back with status "processing" (usually Instagram reels or videos).',
      inputSchema: {
        jobId: z.uuid().describe('The jobId returned by the publishing tool.'),
      },
      annotations: READ_ONLY,
    },
    ({ jobId }) => runTool('get_publish_status', () => getPublishStatus(jobId)),
  );
}
