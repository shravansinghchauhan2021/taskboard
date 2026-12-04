import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { redis, newRedis } from '../cache/redis';
import { query } from '../db/pool';
import { logger } from '../utils/logger';

interface SocketUser {
  id: string;
  name: string;
}

let io: Server | null = null;

const room = (boardId: string) => `board:${boardId}`;
const presenceKey = (boardId: string) => `presence:${boardId}`;

// Sends an event to everyone viewing a board. With the Redis adapter this also
// reaches clients connected to OTHER server instances, which is what lets the
// app scale horizontally. A no-op when sockets are not initialised (unit tests).
export function broadcast(boardId: string, event: string, payload: unknown): void {
  io?.to(room(boardId)).emit(event, payload);
}

async function emitPresence(boardId: string): Promise<void> {
  const entries = await redis.hvals(presenceKey(boardId));
  const unique = new Map<string, SocketUser>();
  for (const raw of entries) {
    const user = JSON.parse(raw) as SocketUser;
    unique.set(user.id, user);
  }
  broadcast(boardId, 'presence', { boardId, users: [...unique.values()] });
}

async function leaveBoard(socket: Socket, boardId: string): Promise<void> {
  await socket.leave(room(boardId));
  await redis.hdel(presenceKey(boardId), socket.id);
  await emitPresence(boardId);
}

export function initSockets(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: { origin: env.CLIENT_URL, credentials: true },
  });
  io.adapter(createAdapter(newRedis(), newRedis()));

  // Authenticate every connection with the same JWT the REST API uses.
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error('Unauthorized'));
      const payload = jwt.verify(token, env.JWT_SECRET) as { sub: string };
      const result = await query<{ id: string; name: string }>(
        'SELECT id, name FROM users WHERE id = $1',
        [payload.sub],
      );
      if (!result.rows[0]) return next(new Error('Unauthorized'));
      socket.data.user = result.rows[0] as SocketUser;
      socket.data.boards = new Set<string>();
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as SocketUser;
    const boards = socket.data.boards as Set<string>;

    socket.on('board:join', async (boardId: string, ack?: (ok: boolean) => void) => {
      try {
        const member = await query('SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2', [
          boardId,
          user.id,
        ]);
        if (!member.rowCount) return ack?.(false);
        await socket.join(room(boardId));
        boards.add(boardId);
        await redis.hset(presenceKey(boardId), socket.id, JSON.stringify(user));
        await redis.expire(presenceKey(boardId), 60 * 60 * 24);
        await emitPresence(boardId);
        ack?.(true);
      } catch (err) {
        logger.warn({ err }, 'board:join failed');
        ack?.(false);
      }
    });

    socket.on('board:leave', async (boardId: string) => {
      boards.delete(boardId);
      await leaveBoard(socket, boardId).catch(() => undefined);
    });

    socket.on('disconnect', async () => {
      for (const boardId of boards) {
        await redis.hdel(presenceKey(boardId), socket.id).catch(() => undefined);
        await emitPresence(boardId).catch(() => undefined);
      }
    });
  });

  return io;
}

export async function closeSockets(): Promise<void> {
  if (io) await io.close();
  io = null;
}
