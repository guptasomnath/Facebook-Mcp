import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  createPhotoPost,
  createTextPost,
  createVideoPost,
  getPosts,
} from '../../services/facebook.service.js';
import {
  afterField,
  limitField,
  pageField,
  PUBLISHES,
  READ_ONLY,
  runTool,
  scheduleAtField,
} from '../toolHelpers.js';

export function registerFacebookTools(server: McpServer): void {
  server.registerTool(
    'facebook_get_posts',
    {
      title: 'Get Facebook Page posts',
      description:
        'Returns posts published by a Facebook Page, newest first, with message, link, image and engagement counts. Use nextCursor to page through older posts.',
      inputSchema: {
        page: pageField,
        limit: limitField,
        after: afterField,
        since: z.iso.datetime({ offset: true }).optional().describe('Only posts created after this ISO date-time.'),
        until: z.iso.datetime({ offset: true }).optional().describe('Only posts created before this ISO date-time.'),
      },
      annotations: READ_ONLY,
    },
    (args) => runTool('facebook_get_posts', () => getPosts(args)),
  );

  server.registerTool(
    'facebook_create_post',
    {
      title: 'Create Facebook text/link post',
      description:
        'Publishes a text post (optionally with a link preview) to the Facebook Page. It is PUBLIC immediately unless scheduleAt is given.',
      inputSchema: {
        page: pageField,
        message: z.string().min(1).describe('The post text.'),
        link: z.url().optional().describe('Optional URL to attach as a link preview.'),
        scheduleAt: scheduleAtField,
      },
      annotations: PUBLISHES,
    },
    (args) => runTool('facebook_create_post', () => createTextPost(args)),
  );

  server.registerTool(
    'facebook_create_photo_post',
    {
      title: 'Create Facebook photo post',
      description:
        'Publishes one or more photos to the Facebook Page. Images must be at PUBLIC URLs that Facebook can download (not local files). It is PUBLIC immediately unless scheduleAt is given.',
      inputSchema: {
        page: pageField,
        imageUrls: z
          .array(z.url())
          .min(1)
          .max(10)
          .describe('1-10 public image URLs (JPEG/PNG). Several images become one multi-photo post.'),
        caption: z.string().optional().describe('Text shown with the photo(s).'),
        scheduleAt: scheduleAtField,
      },
      annotations: PUBLISHES,
    },
    (args) => runTool('facebook_create_photo_post', () => createPhotoPost(args)),
  );

  server.registerTool(
    'facebook_create_video_post',
    {
      title: 'Create Facebook video or reel',
      description:
        'Publishes a video to the Facebook Page from a PUBLIC video URL (MP4 recommended). format "video" = normal Page video (can be scheduled); format "reel" = vertical short video published as a Reel. Facebook processes the video for a few minutes before it is visible.',
      inputSchema: {
        page: pageField,
        videoUrl: z.url().describe('Public URL of the video file.'),
        format: z.enum(['video', 'reel']).default('video').describe('"video" (default) or "reel".'),
        title: z.string().optional().describe('Video title (format "video" only).'),
        description: z.string().optional().describe('Text shown with the video.'),
        scheduleAt: scheduleAtField,
      },
      annotations: PUBLISHES,
    },
    (args) => runTool('facebook_create_video_post', () => createVideoPost(args)),
  );
}
