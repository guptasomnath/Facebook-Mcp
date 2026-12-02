import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const FORMAT_VERSION = 'v1';
const ENCRYPTION_KEY = Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'hex');

/**
 * Encrypts a secret (e.g. a Facebook token) for storage.
 * Output format: "v1:<iv>:<authTag>:<ciphertext>" (base64 parts).
 */
export function encrypt(plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, ENCRYPTION_KEY, iv);
  const cipherText = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    FORMAT_VERSION,
    iv.toString('base64'),
    authTag.toString('base64'),
    cipherText.toString('base64'),
  ].join(':');
}

export function decrypt(payload: string): string {
  const [version, iv, authTag, cipherText] = payload.split(':');
  if (version !== FORMAT_VERSION || !iv || !authTag || !cipherText) {
    throw new Error('Unrecognised encrypted value');
  }

  const decipher = createDecipheriv(ALGORITHM, ENCRYPTION_KEY, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(cipherText, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** URL-safe random string, e.g. for OAuth `state`. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Constant-time comparison (hashing first makes both sides the same length). */
export function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

export function hmacSha256Hex(key: string, value: string): string {
  return createHmac('sha256', key).update(value).digest('hex');
}
