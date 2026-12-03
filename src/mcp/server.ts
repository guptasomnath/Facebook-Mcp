import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerFacebookTools } from './tools/facebook.tools.js';
import { registerInstagramTools } from './tools/instagram.tools.js';
import { registerPageTools } from './tools/pages.tools.js';
import { registerUploadTools } from './tools/uploads.tools.js';

const INSTRUCTIONS = `
This server publishes to Facebook Pages and their linked Instagram accounts, and reads their posts.
- Call list_pages first if you are unsure which page to use; tools use the default page when "page" is omitted.
- Publishing tools post PUBLICLY. Confirm the content with the user before publishing.
- Media must be given as public URLs. For a LOCAL file, call create_image_upload_url (JPG/WebP images) or create_video_upload_url (MP4/MOV videos), upload the file to the returned URL with an HTTP POST (e.g. curl), then use the public URL from the upload response.
- Logging in to Facebook is done by an admin in a browser, not through these tools. If a tool says the connection expired, tell the user an admin must log in again.
`.trim();

/** Creates an MCP server with every tool registered. */
export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: 'facebook-page-mcp', version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  );

  registerPageTools(server);
  registerFacebookTools(server);
  registerInstagramTools(server);
  registerUploadTools(server);

  return server;
}
