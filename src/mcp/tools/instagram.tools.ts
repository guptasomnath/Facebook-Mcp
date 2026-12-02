import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getInstagramPosts, publishToInstagram } from '../../services/instagram.service.js';
import { afterField, limitField, pageField, PUBLISHES, READ_ONLY, runTool } from '../toolHelpers.js';

export function registerInstagramTools(server: McpServer): void {
  server.registerTool(
    'instagram_get_posts',
    {
      title: 'Get Instagram posts',
      description:
        'Returns recent posts of the Instagram account linked to the Facebook Page, newest first, with caption, permalink, likes and comments.',
      inputSchema: {
        page: pageField,
        limit: limitField,
        after: afterField,
      },
      annotations: READ_ONLY,
    },
    (args) => runTool('instagram_get_posts', () => getInstagramPosts(args)),
  );

  server.registerTool(
    'instagram_publish',
    {
      title: 'Publish to Instagram',
      description: [
        'Publishes to the Instagram account linked to the Facebook Page. It is PUBLIC immediately.',
        'Media must be at PUBLIC URLs that Instagram can download (not local files).',
        'postType rules:',
        '- "image": exactly 1 image (JPEG only, aspect ratio between 4:5 and 1.91:1).',
        '- "carousel": 2-10 images and/or videos.',
        '- "reel": exactly 1 video (MP4, vertical 9:16 recommended).',
        '- "story": exactly 1 image or video (captions are not shown on stories).',
        'Videos can take a while to process: if status is "processing", the post is published automatically; check it with get_publish_status.',
      ].join('\n'),
      inputSchema: {
        page: pageField,
        postType: z.enum(['image', 'carousel', 'reel', 'story']),
        media: z
          .array(
            z.object({
              url: z.url().describe('Public URL of the image or video.'),
              type: z.enum(['image', 'video']),
            }),
          )
          .min(1)
          .max(10)
          .describe('The media items, in display order.'),
        caption: z.string().max(2200).optional().describe('Caption with hashtags (max 2200 characters).'),
        shareReelToFeed: z
          .boolean()
          .optional()
          .describe('Reels only: also show the reel in the main profile feed (default true on Instagram).'),
      },
      annotations: PUBLISHES,
    },
    (args) => runTool('instagram_publish', () => publishToInstagram(args)),
  );
}
