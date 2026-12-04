import Redis from 'ioredis';
import { env } from '../config/env';

// General-purpose client (cache, presence, rate limiting).
export const redis = new Redis(env.REDIS_URL, { lazyConnect: false });

// BullMQ and Socket.IO need dedicated connections.
export function newRedis(opts: { forBullMQ?: boolean } = {}): Redis {
  return new Redis(env.REDIS_URL, opts.forBullMQ ? { maxRetriesPerRequest: null } : {});
}

// Board snapshots are cached for a short time; every mutation deletes the key.
const BOARD_TTL_SECONDS = 60;
const boardKey = (id: string) => `board:${id}`;

export async function getCachedBoard<T>(boardId: string): Promise<T | null> {
  const raw = await redis.get(boardKey(boardId));
  return raw ? (JSON.parse(raw) as T) : null;
}

export async function setCachedBoard(boardId: string, value: unknown): Promise<void> {
  await redis.set(boardKey(boardId), JSON.stringify(value), 'EX', BOARD_TTL_SECONDS);
}

export async function invalidateBoard(boardId: string): Promise<void> {
  await redis.del(boardKey(boardId));
}
