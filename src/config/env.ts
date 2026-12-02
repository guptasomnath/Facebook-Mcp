/**
 * All configuration comes from environment variables (.env in development).
 * They are validated once at startup so a missing value fails fast with a clear message.
 */
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: process.env.NODE_ENV === 'production' ? '.env' : '.env.local' });

/** "a, b,c" → ["a", "b", "c"] */
const commaList = (defaultValue = '') =>
  z
    .string()
    .default(defaultValue)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    );

/** Treats an empty string (e.g. `FOO=` in .env) as "not set". */
const optionalString = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  /** Human-readable logs instead of JSON. When unset: on in development, off in production. */
  LOG_PRETTY: optionalString.pipe(z.stringbool().optional()),
  PUBLIC_BASE_URL: z.url().transform((url) => url.replace(/\/+$/, '')),

  DATABASE_URL: z.string().min(1),

  FB_APP_ID: z.string().min(1),
  FB_APP_SECRET: z.string().min(1),
  FB_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/, 'must look like "v24.0"'),
  FB_LOGIN_CONFIG_ID: optionalString,
  FB_SCOPES: commaList(
    'pages_show_list,pages_read_engagement,pages_manage_posts,business_management,instagram_basic,instagram_content_publish',
  ),
  ADMIN_FB_USER_IDS: commaList(),

  MCP_API_KEY: z.string().min(32, 'must be at least 32 characters (run: npm run secrets)'),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'must be 64 hex characters (run: npm run secrets)'),
  SESSION_SECRET: z.string().min(32, 'must be at least 32 characters (run: npm run secrets)'),

  IG_WORKER_INTERVAL_SECONDS: z.coerce.number().int().min(5).default(15),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(`\n❌ Invalid environment variables:\n${z.prettifyError(parsed.error)}\n`);
  console.error('Copy .env.example to .env and fill in the missing values.\n');
  process.exit(1);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';

/** Where the admin logs in and manages pages. */
export const adminUrl = `${env.PUBLIC_BASE_URL}/admin`;
