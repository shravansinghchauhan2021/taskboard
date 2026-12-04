import rateLimit from 'express-rate-limit';
import { RedisStore, RedisReply } from 'rate-limit-redis';
import { redis } from '../cache/redis';

// Counters live in Redis, so the limit is shared across every server instance.
function limiter(prefix: string, windowMs: number, limit: number) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, please slow down' },
    store: new RedisStore({
      prefix: `rl:${prefix}:`,
      sendCommand: (command: string, ...args: string[]) =>
        redis.call(command, ...args) as Promise<RedisReply>,
    }),
  });
}

export const apiLimiter = (limit: number) => limiter('api', 60_000, limit);
// Stricter limit on sign-up / login to slow down password guessing.
export const authLimiter = (limit: number) => limiter('auth', 60_000, limit);
