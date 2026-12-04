import { query } from '../db/pool';
import { HttpError } from '../utils/httpError';
import { broadcast } from '../sockets';
import { invalidateBoard } from '../cache/redis';

export type Role = 'OWNER' | 'EDITOR' | 'VIEWER';
const RANK: Record<Role, number> = { VIEWER: 1, EDITOR: 2, OWNER: 3 };

// Returns the user's role on the board, or throws.
// 404 (not 403) for non-members so we never reveal that a board exists.
export async function requireBoardRole(boardId: string, userId: string, min: Role): Promise<Role> {
  const result = await query<{ role: Role }>(
    'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
    [boardId, userId],
  );
  const role = result.rows[0]?.role;
  if (!role) throw new HttpError(404, 'Board not found');
  if (RANK[role] < RANK[min]) throw new HttpError(403, 'You do not have permission to do that');
  return role;
}

export async function boardIdOfList(listId: string): Promise<string> {
  const r = await query<{ board_id: string }>('SELECT board_id FROM lists WHERE id = $1', [listId]);
  if (!r.rows[0]) throw new HttpError(404, 'List not found');
  return r.rows[0].board_id;
}

export async function boardIdOfCard(cardId: string): Promise<string> {
  const r = await query<{ board_id: string }>('SELECT board_id FROM cards WHERE id = $1', [cardId]);
  if (!r.rows[0]) throw new HttpError(404, 'Card not found');
  return r.rows[0].board_id;
}

// Appends to the board's activity log and tells everyone watching the board.
export async function logActivity(boardId: string, userId: string, action: string): Promise<void> {
  const r = await query<{ id: string; created_at: string }>(
    'INSERT INTO activity_log (board_id, user_id, action) VALUES ($1, $2, $3) RETURNING id, created_at',
    [boardId, userId, action],
  );
  const u = await query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId]);
  broadcast(boardId, 'activity:created', {
    id: r.rows[0].id,
    boardId,
    userId,
    userName: u.rows[0]?.name ?? 'Someone',
    action,
    createdAt: r.rows[0].created_at,
  });
}

// Every mutation ends here: drop the cached snapshot, log it, push it to clients.
export async function publish(
  boardId: string,
  userId: string,
  event: string,
  payload: unknown,
  action: string,
): Promise<void> {
  await invalidateBoard(boardId);
  broadcast(boardId, event, { actorId: userId, ...(payload as object) });
  await logActivity(boardId, userId, action);
}
