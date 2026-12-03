import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createImageUploadUrl, createVideoUploadUrl } from '../../services/uploads.service.js';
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
    () => runTool('create_image_upload_url', async () => createImageUploadUrl()),
  );

  server.registerTool(
    'create_video_upload_url',
    {
      title: 'Get a video upload URL',
      description:
        'Use when a video to post is a LOCAL file. Returns an upload URL that expires after 15 minutes. Upload one MP4 or MOV video (max 300 MB) per request to it with an HTTP multipart/form-data POST in a field named "file", e.g. the curl command in the result; repeat the request for more videos. The upload response gives a public URL for the video, to pass to facebook_create_video_post or instagram_publish.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => runTool('create_video_upload_url', async () => createVideoUploadUrl()),
  );
}
