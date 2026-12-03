/**
 * POST /uploads        → store JPG/WebP images (multipart field "file", 1-10 files)
 * POST /uploads/videos → store an MP4/MOV video (multipart field "file", 1 file)
 * GET  /uploads/<file> → serve them publicly so Facebook / Instagram can download them
 *
 * Upload auth: "?token=" from the create_image_upload_url / create_video_upload_url MCP tool
 * (each token works only on its own endpoint), or "Authorization: Bearer <MCP_API_KEY>" for scripts.
 */
import express, {
  Router,
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { mkdir } from 'node:fs/promises';
import multer from 'multer';
import { env } from '../../config/env.js';
import {
  INCOMING_VIDEO_DIR,
  isValidUploadToken,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_REQUEST,
  MAX_VIDEO_BYTES,
  MAX_VIDEOS_PER_REQUEST,
  saveImages,
  saveVideos,
  UPLOAD_DIR,
  type UploadKind,
} from '../../services/uploads.service.js';
import { safeEqual } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';

export const uploadsRouter = Router();

const imageUpload = multer({
  storage: multer.memoryStorage(), // small files; validated before anything touches disk
  limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_IMAGES_PER_REQUEST },
});

const videoUpload = multer({
  // Too big to hold in memory: streamed to a hidden temp folder, then validated and moved into place.
  // On an upload error multer deletes the temp files itself.
  storage: multer.diskStorage({
    destination: (_req, _file, done) => {
      mkdir(INCOMING_VIDEO_DIR, { recursive: true }).then(
        () => done(null, INCOMING_VIDEO_DIR),
        (error: Error) => done(error, ''),
      );
    },
  }),
  limits: { fileSize: MAX_VIDEO_BYTES, files: MAX_VIDEOS_PER_REQUEST },
});

const UPLOAD_TOOL: Record<UploadKind, string> = {
  image: 'create_image_upload_url',
  video: 'create_video_upload_url',
};

function requireUploadAuth(kind: UploadKind): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const header = req.get('authorization') ?? '';
    const apiKey = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';

    if ((token && isValidUploadToken(kind, token)) || (apiKey && safeEqual(apiKey, env.MCP_API_KEY))) {
      next();
      return;
    }
    res.status(401).json({
      error: `Missing, invalid or expired upload token. Call the ${UPLOAD_TOOL[kind]} tool for a new upload URL.`,
    });
  };
}

function uploadErrorHandler(messages: Partial<Record<multer.ErrorCode, string>>): ErrorRequestHandler {
  return (error, _req, res, next) => {
    if (error instanceof multer.MulterError) {
      res.status(400).json({ error: messages[error.code] ?? error.message });
      return;
    }
    if (error instanceof AppError) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  };
}

uploadsRouter.post(
  '/',
  requireUploadAuth('image'), // before multer, so unauthenticated uploads are never read
  imageUpload.array('file', MAX_IMAGES_PER_REQUEST),
  async (req: Request, res: Response) => {
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Send the image(s) as multipart/form-data in a field named "file".' });
      return;
    }
    res.status(201).json({ files: await saveImages(files) });
  },
  uploadErrorHandler({
    LIMIT_FILE_SIZE: `Each image must be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
    LIMIT_FILE_COUNT: `At most ${MAX_IMAGES_PER_REQUEST} images per upload.`,
    LIMIT_UNEXPECTED_FILE: 'Send the image(s) in a form field named "file".',
  }),
);

uploadsRouter.post(
  '/videos',
  requireUploadAuth('video'),
  videoUpload.array('file', MAX_VIDEOS_PER_REQUEST),
  async (req: Request, res: Response) => {
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Send the video as multipart/form-data in a field named "file".' });
      return;
    }
    res.status(201).json({ files: await saveVideos(files) });
  },
  uploadErrorHandler({
    LIMIT_FILE_SIZE: `The video must be at most ${MAX_VIDEO_BYTES / 1024 / 1024} MB.`,
    LIMIT_FILE_COUNT: 'Upload one video per request. Repeat the request with the same URL for more videos.',
    LIMIT_UNEXPECTED_FILE: 'Send the video in a form field named "file", one video per request.',
  }),
);

uploadsRouter.use(
  express.static(UPLOAD_DIR, {
    index: false,
    dotfiles: 'ignore', // also hides .incoming/, where videos are written while they upload
    immutable: true, // file names are random UUIDs, so content never changes
    maxAge: '30d',
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  }),
);
