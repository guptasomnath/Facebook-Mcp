export type AppErrorCode =
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'RECONNECT_REQUIRED'
  | 'RATE_LIMITED'
  | 'PERMISSION_DENIED'
  | 'UPSTREAM_ERROR';

/**
 * An expected error whose message is safe to show to the AI or the admin.
 * Anything that is NOT an AppError is treated as a bug and only logged.
 */
export class AppError extends Error {
  constructor(
    message: string,
    readonly code: AppErrorCode = 'BAD_REQUEST',
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
