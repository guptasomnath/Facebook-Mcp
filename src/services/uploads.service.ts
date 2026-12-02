/**
 * Image uploads for AI agents.
 *
 * Image bytes cannot sensibly travel through an MCP tool call (they would have to be
 * base64 text written out by the model), so the flow is:
 *   1. MCP tool create_image_upload_url → a signed upload URL that expires after 15 minutes
 *   2. agent POSTs the file(s) there as multipart/form-data (e.g. with curl)
 *   3. files are saved to public/uploads and served at {PUBLIC_BASE_URL}/uploads/<file>
 *   4. agent passes those public URLs to the Facebook / Instagram publishing tools
 */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { hmacSha256Hex, safeEqual } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

export const UPLOAD_DIR = path.resolve('public', 'uploads');
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // Instagram's JPEG limit
export const MAX_FILES_PER_REQUEST = 10; // Facebook multi-photo / Instagram carousel limit
const UPLOAD_URL_TTL_SECONDS = 15 * 60;

const IMAGE_TYPES = {
  jpg: 'image/jpeg',
  webp: 'image/webp',
} as const;
type ImageExtension = keyof typeof IMAGE_TYPES;

// ─── Signed upload tokens (stateless: "<expiresAtUnixSeconds>.<hmac>") ─────

function sign(expiresAt: number): string {
  return hmacSha256Hex(env.SESSION_SECRET, `image-upload:${expiresAt}`);
}

function createUploadToken(): { token: string; expiresAt: Date } {
  const expiresAt = Math.floor(Date.now() / 1000) + UPLOAD_URL_TTL_SECONDS;
  return { token: `${expiresAt}.${sign(expiresAt)}`, expiresAt: new Date(expiresAt * 1000) };
}

export function isValidUploadToken(token: string): boolean {
  const [expiresAtText, signature] = token.split('.');
  const expiresAt = Number(expiresAtText);
  if (!signature || !Number.isInteger(expiresAt)) return false;
  if (expiresAt < Date.now() / 1000) return false;
  return safeEqual(signature, sign(expiresAt));
}

// ─── MCP tool: hand the agent an upload URL ────────────────────────────────

export function createUploadUrl() {
  const { token, expiresAt } = createUploadToken();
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
    maxFilesPerRequest: MAX_FILES_PER_REQUEST,
    curl: `curl -sS -F 'file=@/path/to/image.jpg' '${uploadUrl}'`,
    curlSeveralFiles: `curl -sS -F 'file=@/path/a.jpg' -F 'file=@/path/b.jpg' '${uploadUrl}'`,
    response: 'JSON { "files": [{ "url": "<public image URL>", ... }] }. Pass each "url" to the publishing tools.',
    note: 'Instagram accepts JPEG only. Use JPG files for Instagram posts.',
    ...(warning && { warning }),
  };
}

/** Facebook downloads images from our URL, so it must be reachable from the internet. */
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
    ? `PUBLIC_BASE_URL (${env.PUBLIC_BASE_URL}) is not reachable from the internet, so Facebook and Instagram cannot download uploaded images. Uploading works, but publishing these URLs will fail until the server runs on a public URL (or behind a tunnel).`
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
