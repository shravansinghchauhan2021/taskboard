import pino from 'pino';
import { env } from '../config/env';

// Structured JSON logs, the format real production services use.
export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
});
