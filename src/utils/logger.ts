import { pino } from 'pino';
import { env, isProduction } from '../config/env.js';

export const logger = pino({
  level: env.LOG_LEVEL,
  // Never let tokens or credentials reach the logs, even by accident.
  redact: {
    paths: [
      'access_token',
      'accessToken',
      'token',
      '*.access_token',
      '*.accessToken',
      '*.token',
      'req.headers.authorization',
      'req.headers.cookie',
    ],
    censor: '[redacted]',
  },
  // Pretty, colored logs in development; plain JSON in production (what log tools expect).
  // LOG_PRETTY=true / false overrides either default.
  transport:
    (env.LOG_PRETTY ?? !isProduction)
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } }
      : undefined,
});
