/**
 * Image and video uploads for AI agents.
 *
 * Media bytes cannot sensibly travel through an MCP tool call (they would have to be
 * base64 text written out by the model), so the flow is:
 *   1. MCP tool create_image_upload_url / create_video_upload_url → a signed upload URL that expires after 15 minutes
 *   2. agent POSTs the file(s) there as multipart/form-data (e.g. with curl)
 *   3. files are saved to public/uploads and served at {PUBLIC_BASE_URL}/uploads/<file>
 *   4. agent passes those public URLs to the Facebook / Instagram publishing tools
 */
import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { hmacSha256Hex, safeEqual } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

export const UPLOAD_DIR = path.resolve('public', 'uploads');
/** Videos are written here while they upload. Hidden: express.static never serves dot-folders. */
export const INCOMING_VIDEO_DIR = path.join(UPLOAD_DIR, '.incoming');

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // Instagram's JPEG limit
export const MAX_IMAGES_PER_REQUEST = 10; // Facebook multi-photo / Instagram carousel limit
export const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
export const MAX_VIDEOS_PER_REQUEST = 1; // big files: one per request, so a failure only loses that one
const UPLOAD_URL_TTL_SECONDS = 15 * 60;

const IMAGE_TYPES = {
  jpg: 'image/jpeg',
  webp: 'image/webp',
} as const;
type ImageExtension = keyof typeof IMAGE_TYPES;

const VIDEO_TYPES = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
} as const;
type VideoExtension = keyof typeof VIDEO_TYPES;

export type UploadKind = 'image' | 'video';

// ─── Signed upload tokens (stateless: "<expiresAtUnixSeconds>.<hmac>") ─────
// The kind is part of the signature, so an image token cannot be used to upload videos and vice versa.

function sign(kind: UploadKind, expiresAt: number): string {
  return hmacSha256Hex(env.SESSION_SECRET, `${kind}-upload:${expiresAt}`);
}

function createUploadToken(kind: UploadKind): { token: string; expiresAt: Date } {
  const expiresAt = Math.floor(Date.now() / 1000) + UPLOAD_URL_TTL_SECONDS;
  return { token: `${expiresAt}.${sign(kind, expiresAt)}`, expiresAt: new Date(expiresAt * 1000) };
}

export function isValidUploadToken(kind: UploadKind, token: string): boolean {
  const [expiresAtText, signature] = token.split('.');
  const expiresAt = Number(expiresAtText);
  if (!signature || !Number.isInteger(expiresAt)) return false;
  if (expiresAt < Date.now() / 1000) return false;
  return safeEqual(signature, sign(kind, expiresAt));
}

// ─── MCP tools: hand the agent an upload URL ───────────────────────────────

export function createImageUploadUrl() {
  const { token, expiresAt } = createUploadToken('image');
  const uploadUrl = `${env.PUBLIC_BASE_URL}/uploads?token=${token}`;
  const warning = publicUrlWarning();

  return {
    uploadUrl,
    expiresAt: expiresAt.toISOString(),
    method: 'POST',
    contentType: 'multipart/form-data',
    fileField: 'file',
    acceptedFormats: ['JPG/JPEG', 'WebP'],
    maxFileSizeMb: MAX_IMAGE_BYTES / 1024 / 1024,
    maxFilesPerRequest: MAX_IMAGES_PER_REQUEST,
    curl: `curl -sS -F 'file=@/path/to/image.jpg' '${uploadUrl}'`,
    curlSeveralFiles: `curl -sS -F 'file=@/path/a.jpg' -F 'file=@/path/b.jpg' '${uploadUrl}'`,
    response: 'JSON { "files": [{ "url": "<public image URL>", ... }] }. Pass each "url" to the publishing tools.',
    note: 'Instagram accepts JPEG only. Use JPG files for Instagram posts.',
    ...(warning && { warning }),
  };
}

export function createVideoUploadUrl() {
  const { token, expiresAt } = createUploadToken('video');
  const uploadUrl = `${env.PUBLIC_BASE_URL}/uploads/videos?token=${token}`;
  const warning = publicUrlWarning();

  return {
    uploadUrl,
    expiresAt: expiresAt.toISOString(),
    method: 'POST',
    contentType: 'multipart/form-data',
    fileField: 'file',
    acceptedFormats: ['MP4', 'MOV'],
    maxFileSizeMb: MAX_VIDEO_BYTES / 1024 / 1024,
    maxFilesPerRequest: MAX_VIDEOS_PER_REQUEST,
    curl: `curl -sS -F 'file=@/path/to/video.mp4' '${uploadUrl}'`,
    response:
      'JSON { "files": [{ "url": "<public video URL>", ... }] }. Pass the "url" to facebook_create_video_post or instagram_publish.',
    note: [
      'Upload one video per request; repeat the request with the same URL for more videos until it expires.',
      'Instagram needs H.264 or HEVC video with AAC audio, and reels and stories should be vertical (9:16).',
      'If Instagram cannot process a video, re-encode it: ffmpeg -i in.mov -c:v libx264 -c:a aac -movflags +faststart out.mp4',
    ].join(' '),
    ...(warning && { warning }),
  };
}

/** Facebook downloads media from our URL, so it must be reachable from the internet. */
function publicUrlWarning(): string | undefined {
  const host = new URL(env.PUBLIC_BASE_URL).hostname;
  const isPrivate =
    host === 'localhost' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    /^(127|10)\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);

  return isPrivate
    ? `PUBLIC_BASE_URL (${env.PUBLIC_BASE_URL}) is not reachable from the internet, so Facebook and Instagram cannot download uploaded files. Uploading works, but publishing these URLs will fail until the server runs on a public URL (or behind a tunnel).`
    : undefined;
}

// ─── HTTP endpoint: validate and store uploaded images ─────────────────────

/** Detects the real type from the file's first bytes; the client's MIME type is not trusted. */
function detectImageType(bytes: Buffer): ImageExtension | undefined {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return undefined;
}

interface IncomingImage {
  buffer: Buffer;
  originalname: string;
}

/** Validates every file first, then saves them under random names (never the client's name). */
export async function saveImages(files: IncomingImage[]) {
  const checked = files.map((file) => {
    const extension = detectImageType(file.buffer);
    if (!extension) {
      throw new AppError(`"${file.originalname}" is not a JPG or WebP image.`);
    }
    return { file, extension };
  });

  await mkdir(UPLOAD_DIR, { recursive: true });

  return Promise.all(
    checked.map(async ({ file, extension }) => {
      const filename = `${randomUUID()}.${extension}`;
      await writeFile(path.join(UPLOAD_DIR, filename), file.buffer, { flag: 'wx' });
      return {
        url: `${env.PUBLIC_BASE_URL}/uploads/${filename}`,
        filename,
        originalName: file.originalname,
        contentType: IMAGE_TYPES[extension],
        sizeBytes: file.buffer.length,
      };
    }),
  );
}

// ─── HTTP endpoint: validate and store uploaded videos ─────────────────────

/**
 * ISO base media files that are not videos (HEIC/AVIF photos, M4A audio). They share the
 * MP4 container ("ftyp" box), so they are told apart by their major brand.
 */
const NON_VIDEO_BRANDS = new Set([
  'heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis',
  'M4A ', 'M4B ', 'M4P ',
]);

/** MP4 and MOV both start with an "ftyp" box; its major brand "qt  " marks QuickTime (MOV). */
function detectVideoType(bytes: Buffer): VideoExtension | undefined {
  if (bytes.length < 12 || bytes.toString('latin1', 4, 8) !== 'ftyp') return undefined;
  const brand = bytes.toString('latin1', 8, 12);
  if (brand === 'qt  ') return 'mov';
  if (NON_VIDEO_BRANDS.has(brand)) return undefined;
  return 'mp4';
}

async function readFileStart(filePath: string, length: number): Promise<Buffer> {
  const handle = await open(filePath, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

interface IncomingVideo {
  /** Temporary file in INCOMING_VIDEO_DIR, written by the upload middleware. */
  path: string;
  originalname: string;
  size: number;
}

/**
 * Validates every video first, then moves them from the temp folder into UPLOAD_DIR under random
 * names. Temp files that were not moved (invalid upload or an error) are always deleted.
 */
export async function saveVideos(files: IncomingVideo[]) {
  try {
    const checked = await Promise.all(
      files.map(async (file) => {
        const extension = detectVideoType(await readFileStart(file.path, 12));
        if (!extension) {
          throw new AppError(`"${file.originalname}" is not an MP4 or MOV video.`);
        }
        return { file, extension };
      }),
    );

    return await Promise.all(
      checked.map(async ({ file, extension }) => {
        const filename = `${randomUUID()}.${extension}`;
        await rename(file.path, path.join(UPLOAD_DIR, filename)); // same volume, so no copy
        return {
          url: `${env.PUBLIC_BASE_URL}/uploads/${filename}`,
          filename,
          originalName: file.originalname,
          contentType: VIDEO_TYPES[extension],
          sizeBytes: file.size,
        };
      }),
    );
  } finally {
    await Promise.all(files.map((file) => rm(file.path, { force: true })));
  }
}
