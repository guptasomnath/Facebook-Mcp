/**
 * The ONLY place that makes HTTP calls to Facebook.
 * Handles: API version, appsecret_proof, error parsing, retries for safe (GET) calls.
 */
import { env } from '../config/env.js';
import { hmacSha256Hex } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

export const GRAPH_URL = `https://graph.facebook.com/${env.FB_GRAPH_VERSION}`;
/** Facebook recommends this host for video uploads. */
export const GRAPH_VIDEO_URL = `https://graph-video.facebook.com/${env.FB_GRAPH_VERSION}`;

export type GraphParams = Record<string, string | number | boolean | undefined>;

export interface GraphRequestOptions {
  /** User or Page access token. Adds access_token + appsecret_proof. */
  accessToken?: string;
  params?: GraphParams;
  /** Override the host (e.g. GRAPH_VIDEO_URL). Ignored when `path` is a full URL. */
  baseUrl?: string;
  headers?: Record<string, string>;
}

/** Cursor-paginated Graph API list response. */
export interface Paged<T> {
  data: T[];
  paging?: { cursors?: { before?: string; after?: string }; next?: string };
}

/** Error returned by the Graph API, with helpers to classify it. */
export class GraphApiError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly isTransient = false,
    readonly fbtraceId?: string,
  ) {
    super(message);
    this.name = 'GraphApiError';
  }

  /** The token expired, was revoked, or the user changed their password. */
  get isTokenInvalid(): boolean {
    return this.code === 190 || this.code === 102;
  }

  get isRateLimited(): boolean {
    return [4, 17, 32, 613, 80001].includes(this.code ?? -1);
  }

  get isPermissionError(): boolean {
    return this.code === 10 || (this.code !== undefined && this.code >= 200 && this.code < 300);
  }
}

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_GET_ATTEMPTS = 3;

export function graphGet<T>(path: string, options: GraphRequestOptions = {}): Promise<T> {
  return graphRequest<T>('GET', path, options);
}

/** POSTs are never retried automatically, so a post is never published twice. */
export function graphPost<T>(path: string, options: GraphRequestOptions = {}): Promise<T> {
  return graphRequest<T>('POST', path, options);
}

async function graphRequest<T>(
  method: 'GET' | 'POST',
  path: string,
  options: GraphRequestOptions,
  attempt = 1,
): Promise<T> {
  const url = buildUrl(path, options.baseUrl);
  const params = buildParams(options);

  let body: URLSearchParams | undefined;
  if (method === 'GET') {
    url.search = params.toString();
  } else {
    body = params; // sent as application/x-www-form-urlencoded
  }

  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      body,
      headers: options.headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    // Network failure or timeout.
    const networkError = new GraphApiError(
      `Could not reach Facebook: ${(error as Error).message}`,
      0,
      undefined,
      undefined,
      true,
    );
    return retryOrThrow(networkError, method, path, options, attempt);
  }

  const json = (await response.json().catch(() => ({}))) as Record<string, any>;

  // Log the path only — the full URL contains the access token.
  logger.debug(
    { method, path: url.pathname, status: response.status, ms: Date.now() - startedAt },
    'graph api call',
  );
  warnIfNearRateLimit(response);

  if (!response.ok || json.error) {
    const error = json.error ?? {};
    const graphError = new GraphApiError(
      error.error_user_msg ?? error.message ?? `Facebook returned HTTP ${response.status}`,
      response.status,
      error.code,
      error.error_subcode,
      error.is_transient === true || response.status >= 500,
      error.fbtrace_id,
    );
    return retryOrThrow(graphError, method, path, options, attempt);
  }

  return json as T;
}

async function retryOrThrow<T>(
  error: GraphApiError,
  method: 'GET' | 'POST',
  path: string,
  options: GraphRequestOptions,
  attempt: number,
): Promise<T> {
  const canRetry = method === 'GET' && error.isTransient && attempt < MAX_GET_ATTEMPTS;
  if (!canRetry) throw error;

  logger.warn({ path, attempt, error: error.message }, 'Retrying Graph API call');
  await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  return graphRequest<T>(method, path, options, attempt + 1);
}

function buildUrl(path: string, baseUrl = GRAPH_URL): URL {
  if (path.startsWith('https://')) return new URL(path);
  return new URL(`${baseUrl}/${path.replace(/^\/+/, '')}`);
}

function buildParams(options: GraphRequestOptions): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options.params ?? {})) {
    if (value !== undefined) params.set(key, String(value));
  }
  if (options.accessToken) {
    params.set('access_token', options.accessToken);
    // Proves the call comes from our server (enable "Require App Secret" in the Meta app).
    params.set('appsecret_proof', hmacSha256Hex(env.FB_APP_SECRET, options.accessToken));
  }
  return params;
}

interface UsageNumbers {
  call_count?: number;
  total_cputime?: number;
  total_time?: number;
}

/** Facebook reports usage (0-100%) in response headers. Warn before we get throttled. */
function warnIfNearRateLimit(response: Response): void {
  const usage: UsageNumbers[] = [];

  // X-App-Usage: {"call_count":5,"total_cputime":1,"total_time":2}
  const appUsage = parseJsonHeader<UsageNumbers>(response, 'x-app-usage');
  if (appUsage) usage.push(appUsage);

  // X-Business-Use-Case-Usage: {"<business-id>":[{"type":"pages","call_count":5,...}]}
  const businessUsage = parseJsonHeader<Record<string, UsageNumbers[]>>(
    response,
    'x-business-use-case-usage',
  );
  if (businessUsage) usage.push(...Object.values(businessUsage).flat());

  const highest = Math.max(
    0,
    ...usage.flatMap((u) => [u.call_count ?? 0, u.total_cputime ?? 0, u.total_time ?? 0]),
  );
  if (highest >= 80) {
    logger.warn({ usagePercent: highest }, 'Facebook API usage is high — calls may be throttled soon');
  }
}

function parseJsonHeader<T>(response: Response, name: string): T | undefined {
  const value = response.headers.get(name);
  if (!value) return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}
