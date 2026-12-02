import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createUploadUrl } from '../../services/uploads.service.js';
import { runTool } from '../toolHelpers.js';

export function registerUploadTools(server: McpServer): void {
  server.registerTool(
    'create_image_upload_url',
    {
      title: 'Get an image upload URL',
      description:
        'Use when an image to post is a LOCAL file. Returns an upload URL that expires after 15 minutes. Upload 1-10 JPG or WebP images (max 8 MB each) to it with an HTTP multipart/form-data POST in a field named "file", e.g. the curl command in the result. The upload response gives a public URL for each image, to pass to facebook_create_photo_post or instagram_publish. Instagram accepts JPEG only.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => runTool('create_image_upload_url', async () => createUploadUrl()),
  );
}
