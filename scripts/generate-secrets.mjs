// Prints fresh random values for the secret env vars. Paste them into .env.
import { randomBytes } from 'node:crypto';

console.log(`MCP_API_KEY=${randomBytes(32).toString('base64url')}`);
console.log(`TOKEN_ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`);
console.log(`SESSION_SECRET=${randomBytes(32).toString('base64url')}`);
