import crypto from 'crypto';
import { query, tx } from '../db/pool';
import { HttpError } from '../utils/httpError';
import { getCachedBoard, setCachedBoard, invalidateBoard } from '../cache/redis';
import { enqueueInviteEmail } from '../queues/email';
import { env } from '../config/env';
import { broadcast } from '../sockets';
import { Role, requireBoardRole, logActivity, publish } from './access';

export interface CardDto {
  id: string;
  listId: string;
  title: string;
  description: string;
  position: number;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface ListDto {
  id: string;
  title: string;
  position: number;
  cards: CardDto[];
}
export interface BoardSnapshot {
  id: string;
  title: string;
  ownerId: string;
  members: { userId: string; name: string; email: string; role: Role }[];
  lists: ListDto[];
}

export async function listBoards(userId: string) {
  const r = await query(
    `SELECT b.id, b.title, b.owner_id AS "ownerId", m.role, b.created_at AS "createdAt"
       FROM boards b JOIN board_members m ON m.board_id = b.id
      WHERE m.user_id = $1
      ORDER BY b.created_at DESC`,
    [userId],
  );
  return r.rows;
}

export async function createBoard(userId: string, title: string) {
  return tx(async (c) => {
    const b = await c.query(
      'INSERT INTO boards (title, owner_id) VALUES ($1, $2) RETURNING id, title, owner_id AS "ownerId", created_at AS "createdAt"',
      [title.trim(), userId],
    );
    const board = b.rows[0];
    await c.query("INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'OWNER')", [
      board.id,
      userId,
    ]);
    const defaults = ['To Do', 'In Progress', 'Done'];
    for (let i = 0; i < defaults.length; i++) {
      await c.query('INSERT INTO lists (board_id, title, position) VALUES ($1, $2, $3)', [
        board.id,
        defaults[i],
        (i + 1) * 1000,
      ]);
    }
    await c.query('INSERT INTO activity_log (board_id, user_id, action) VALUES ($1, $2, $3)', [
      board.id,
      userId,
      `created the board "${board.title}"`,
    ]);
    return { ...board, role: 'OWNER' as Role };
  });
}

// Full board (members, lists, cards). Cached in Redis for 60s; any mutation
// invalidates it. The returned flag tells the route whether it was a cache hit.
export async function getBoard(
  boardId: string,
  userId: string,
): Promise<{ board: BoardSnapshot; role: Role; cacheHit: boolean }> {
  const role = await requireBoardRole(boardId, userId, 'VIEWER');
  const cached = await getCachedBoard<BoardSnapshot>(boardId);
  if (cached) return { board: cached, role, cacheHit: true };

  const [b, members, lists, cards] = await Promise.all([
    query<{ id: string; title: string; ownerId: string }>(
      'SELECT id, title, owner_id AS "ownerId" FROM boards WHERE id = $1',
      [boardId],
    ),
    query(
      `SELECT m.user_id AS "userId", u.name, u.email, m.role
         FROM board_members m JOIN users u ON u.id = m.user_id
        WHERE m.board_id = $1 ORDER BY m.created_at`,
      [boardId],
    ),
    query('SELECT id, title, position FROM lists WHERE board_id = $1 ORDER BY position', [boardId]),
    query(
      `SELECT id, list_id AS "listId", title, description, position,
              due_date AS "dueDate", created_at AS "createdAt", updated_at AS "updatedAt"
         FROM cards WHERE board_id = $1 ORDER BY position`,
      [boardId],
    ),
  ]);
  if (!b.rows[0]) throw new HttpError(404, 'Board not found');

  const board: BoardSnapshot = {
    ...b.rows[0],
    members: members.rows as BoardSnapshot['members'],
    lists: (lists.rows as Omit<ListDto, 'cards'>[]).map((l) => ({
      ...l,
      cards: (cards.rows as CardDto[]).filter((c) => c.listId === l.id),
    })),
  };
  await setCachedBoard(boardId, board);
  return { board, role, cacheHit: false };
}

export async function renameBoard(userId: string, boardId: string, title: string) {
  await requireBoardRole(boardId, userId, 'OWNER');
  await query('UPDATE boards SET title = $1 WHERE id = $2', [title.trim(), boardId]);
  await publish(boardId, userId, 'board:renamed', { boardId, title }, `renamed the board to "${title}"`);
  return { id: boardId, title };
}

export async function deleteBoard(userId: string, boardId: string) {
  await requireBoardRole(boardId, userId, 'OWNER');
  await query('DELETE FROM boards WHERE id = $1', [boardId]);
  await invalidateBoard(boardId);
  broadcast(boardId, 'board:deleted', { boardId });
}

export async function getActivity(userId: string, boardId: string) {
  await requireBoardRole(boardId, userId, 'VIEWER');
  const r = await query(
    `SELECT a.id, a.board_id AS "boardId", a.user_id AS "userId", u.name AS "userName",
            a.action, a.created_at AS "createdAt"
       FROM activity_log a JOIN users u ON u.id = a.user_id
      WHERE a.board_id = $1 ORDER BY a.created_at DESC LIMIT 50`,
    [boardId],
  );
  return r.rows;
}

export async function removeMember(userId: string, boardId: string, memberId: string) {
  // Owners can remove anyone else; any member may remove themselves (leave).
  if (memberId !== userId) await requireBoardRole(boardId, userId, 'OWNER');
  else await requireBoardRole(boardId, userId, 'VIEWER');
  const target = await query<{ role: Role }>(
    'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
    [boardId, memberId],
  );
  if (!target.rows[0]) throw new HttpError(404, 'Member not found');
  if (target.rows[0].role === 'OWNER') throw new HttpError(400, 'The owner cannot be removed');
  await query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [boardId, memberId]);
  await publish(boardId, userId, 'members:changed', { boardId }, 'removed a member from the board');
}

export async function createInvite(userId: string, boardId: string, email: string, role: 'EDITOR' | 'VIEWER') {
  await requireBoardRole(boardId, userId, 'OWNER');
  const existing = await query(
    `SELECT 1 FROM board_members m JOIN users u ON u.id = m.user_id
      WHERE m.board_id = $1 AND lower(u.email) = lower($2)`,
    [boardId, email],
  );
  if (existing.rowCount) throw new HttpError(409, 'That person is already on the board');

  // Re-inviting the same email replaces the earlier pending invite instead of piling up duplicates.
  await query(
    'DELETE FROM board_invites WHERE board_id = $1 AND lower(email) = lower($2) AND accepted_at IS NULL',
    [boardId, email.trim()],
  );

  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await query(
    `INSERT INTO board_invites (board_id, email, role, token, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [boardId, email.trim(), role, token, userId, expiresAt],
  );
  const info = await query<{ title: string; name: string }>(
    'SELECT b.title, u.name FROM boards b, users u WHERE b.id = $1 AND u.id = $2',
    [boardId, userId],
  );
  await enqueueInviteEmail({
    to: email.trim(),
    inviterName: info.rows[0].name,
    boardTitle: info.rows[0].title,
    link: `${env.CLIENT_URL}/invite/${token}`,
  });
  await logActivity(boardId, userId, `invited ${email.trim()} as ${role.toLowerCase()}`);
  return { token, email: email.trim(), role, expiresAt };
}

// Pending invitations for the signed-in user's email, shown inside the app.
export async function myInvites(userEmail: string) {
  const r = await query(
    `SELECT i.token, i.role, i.expires_at AS "expiresAt", b.title AS "boardTitle", u.name AS "inviterName"
       FROM board_invites i
       JOIN boards b ON b.id = i.board_id
       JOIN users u ON u.id = i.invited_by
      WHERE lower(i.email) = lower($1) AND i.accepted_at IS NULL AND i.expires_at > now()
        AND NOT EXISTS (
          SELECT 1 FROM board_members m JOIN users mu ON mu.id = m.user_id
           WHERE m.board_id = i.board_id AND lower(mu.email) = lower($1))
      ORDER BY i.created_at DESC`,
    [userEmail],
  );
  return r.rows;
}

export async function getInvite(token: string) {
  const r = await query(
    `SELECT i.email, i.role, i.expires_at AS "expiresAt", i.accepted_at AS "acceptedAt", b.title AS "boardTitle"
       FROM board_invites i JOIN boards b ON b.id = i.board_id WHERE i.token = $1`,
    [token],
  );
  if (!r.rows[0]) throw new HttpError(404, 'Invite not found');
  return r.rows[0];
}

export async function acceptInvite(userId: string, userEmail: string, token: string) {
  return tx(async (c) => {
    const r = await c.query(
      `SELECT id, board_id, email, role, expires_at, accepted_at
         FROM board_invites WHERE token = $1 FOR UPDATE`,
      [token],
    );
    const invite = r.rows[0];
    if (!invite) throw new HttpError(404, 'Invite not found');
    if (invite.accepted_at) throw new HttpError(410, 'This invite has already been used');
    if (new Date(invite.expires_at) < new Date()) throw new HttpError(410, 'This invite has expired');
    if (invite.email.toLowerCase() !== userEmail.toLowerCase()) {
      throw new HttpError(403, 'This invite was sent to a different email address');
    }
    await c.query(
      `INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (board_id, user_id) DO NOTHING`,
      [invite.board_id, userId, invite.role],
    );
    await c.query('UPDATE board_invites SET accepted_at = now() WHERE id = $1', [invite.id]);
    return { boardId: invite.board_id as string, role: invite.role as Role };
  }).then(async (result) => {
    await publish(result.boardId, userId, 'members:changed', { boardId: result.boardId }, 'joined the board');
    return result;
  });
}
