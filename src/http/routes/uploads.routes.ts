/**
 * POST /uploads  → store JPG/WebP images (multipart field "file", 1-10 files)
 * GET  /uploads/<file> → serve them publicly so Facebook / Instagram can download them
 *
 * Upload auth: "?token=" from the create_image_upload_url MCP tool,
 * or "Authorization: Bearer <MCP_API_KEY>" for scripts.
 */
import express, {
  Router,
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import multer from 'multer';
import { env } from '../../config/env.js';
import {
  isValidUploadToken,
  MAX_FILES_PER_REQUEST,
  MAX_IMAGE_BYTES,
  saveImages,
  UPLOAD_DIR,
} from '../../services/uploads.service.js';
import { safeEqual } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';

export const uploadsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(), // small files; validated before anything touches disk
  limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_FILES_PER_REQUEST },
});

function requireUploadAuth(req: Request, res: Response, next: NextFunction): void {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const header = req.get('authorization') ?? '';
  const apiKey = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';

  if ((token && isValidUploadToken(token)) || (apiKey && safeEqual(apiKey, env.MCP_API_KEY))) {
    next();
    return;
  }
  res.status(401).json({
    error: 'Missing, invalid or expired upload token. Call the create_image_upload_url tool for a new upload URL.',
  });
}

uploadsRouter.post(
  '/',
  requireUploadAuth, // before multer, so unauthenticated uploads are never read
  upload.array('file', MAX_FILES_PER_REQUEST),
  async (req: Request, res: Response) => {
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Send the image(s) as multipart/form-data in a field named "file".' });
      return;
    }
    res.status(201).json({ files: await saveImages(files) });
  },
);

uploadsRouter.use(
  express.static(UPLOAD_DIR, {
    index: false,
    dotfiles: 'ignore',
    immutable: true, // file names are random UUIDs, so content never changes
    maxAge: '30d',
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  }),
);

const MULTER_MESSAGES: Partial<Record<multer.ErrorCode, string>> = {
  LIMIT_FILE_SIZE: `Each image must be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
  LIMIT_FILE_COUNT: `At most ${MAX_FILES_PER_REQUEST} images per upload.`,
  LIMIT_UNEXPECTED_FILE: 'Send the image(s) in a form field named "file".',
};

const handleUploadError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof multer.MulterError) {
    res.status(400).json({ error: MULTER_MESSAGES[error.code] ?? error.message });
    return;
  }
  if (error instanceof AppError) {
    res.status(400).json({ error: error.message });
    return;
  }
  next(error);
};
uploadsRouter.use(handleUploadError);
