import { query } from '../db/pool';
import { HttpError } from '../utils/httpError';
import { requireBoardRole, boardIdOfList, boardIdOfCard, publish } from './access';

const CARD_COLUMNS = `id, list_id AS "listId", board_id AS "boardId", title, description, position,
  due_date AS "dueDate", created_at AS "createdAt", updated_at AS "updatedAt"`;

// ---------- lists ----------

export async function createList(userId: string, boardId: string, title: string) {
  await requireBoardRole(boardId, userId, 'EDITOR');
  const pos = await query<{ next: number }>(
    'SELECT COALESCE(MAX(position), 0) + 1000 AS next FROM lists WHERE board_id = $1',
    [boardId],
  );
  const r = await query(
    'INSERT INTO lists (board_id, title, position) VALUES ($1, $2, $3) RETURNING id, title, position',
    [boardId, title.trim(), pos.rows[0].next],
  );
  const list = { ...(r.rows[0] as { id: string; title: string; position: number }), cards: [] };
  await publish(boardId, userId, 'list:created', { boardId, list }, `added the list "${list.title}"`);
  return list;
}

export async function updateList(
  userId: string,
  listId: string,
  patch: { title?: string; position?: number },
) {
  const boardId = await boardIdOfList(listId);
  await requireBoardRole(boardId, userId, 'EDITOR');
  const r = await query(
    `UPDATE lists SET title = COALESCE($1, title), position = COALESCE($2, position)
      WHERE id = $3 RETURNING id, title, position`,
    [patch.title?.trim() ?? null, patch.position ?? null, listId],
  );
  const list = r.rows[0];
  await publish(
    boardId,
    userId,
    'list:updated',
    { boardId, list },
    patch.title ? `renamed a list to "${list.title}"` : `reordered the list "${list.title}"`,
  );
  return list;
}

export async function deleteList(userId: string, listId: string) {
  const boardId = await boardIdOfList(listId);
  await requireBoardRole(boardId, userId, 'EDITOR');
  const r = await query<{ title: string }>('DELETE FROM lists WHERE id = $1 RETURNING title', [listId]);
  await publish(boardId, userId, 'list:deleted', { boardId, listId }, `deleted the list "${r.rows[0].title}"`);
}

// ---------- cards ----------

export async function createCard(
  userId: string,
  listId: string,
  input: { title: string; description?: string; dueDate?: string | null },
) {
  const boardId = await boardIdOfList(listId);
  await requireBoardRole(boardId, userId, 'EDITOR');
  const pos = await query<{ next: number }>(
    'SELECT COALESCE(MAX(position), 0) + 1000 AS next FROM cards WHERE list_id = $1',
    [listId],
  );
  const r = await query(
    `INSERT INTO cards (board_id, list_id, title, description, position, due_date)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${CARD_COLUMNS}`,
    [boardId, listId, input.title.trim(), input.description ?? '', pos.rows[0].next, input.dueDate ?? null],
  );
  const card = r.rows[0];
  await publish(boardId, userId, 'card:created', { boardId, card }, `added the card "${card.title}"`);
  return card;
}

export async function updateCard(
  userId: string,
  cardId: string,
  patch: {
    title?: string;
    description?: string;
    dueDate?: string | null;
    listId?: string;
    position?: number;
  },
) {
  const boardId = await boardIdOfCard(cardId);
  await requireBoardRole(boardId, userId, 'EDITOR');

  const before = await query<{ listId: string; title: string }>(
    'SELECT list_id AS "listId", title FROM cards WHERE id = $1',
    [cardId],
  );
  let toListTitle: string | null = null;
  if (patch.listId && patch.listId !== before.rows[0].listId) {
    const target = await query<{ board_id: string; title: string }>(
      'SELECT board_id, title FROM lists WHERE id = $1',
      [patch.listId],
    );
    // A card may only move to a list on the same board.
    if (!target.rows[0] || target.rows[0].board_id !== boardId) {
      throw new HttpError(400, 'Target list is not on this board');
    }
    toListTitle = target.rows[0].title;
  }

  // dueDate: undefined = leave alone, null = clear it, string = set it.
  const dueProvided = patch.dueDate !== undefined;
  const r = await query(
    `UPDATE cards SET
        title       = COALESCE($1, title),
        description = COALESCE($2, description),
        list_id     = COALESCE($3, list_id),
        position    = COALESCE($4, position),
        due_date    = CASE WHEN $5 THEN $6::timestamptz ELSE due_date END,
        updated_at  = now()
      WHERE id = $7 RETURNING ${CARD_COLUMNS}`,
    [
      patch.title?.trim() ?? null,
      patch.description ?? null,
      patch.listId ?? null,
      patch.position ?? null,
      dueProvided,
      patch.dueDate ?? null,
      cardId,
    ],
  );
  const card = r.rows[0];
  const moved = toListTitle !== null;
  await publish(
    boardId,
    userId,
    moved ? 'card:moved' : 'card:updated',
    { boardId, card },
    moved ? `moved "${card.title}" to ${toListTitle}` : `updated the card "${card.title}"`,
  );
  return card;
}

export async function deleteCard(userId: string, cardId: string) {
  const boardId = await boardIdOfCard(cardId);
  await requireBoardRole(boardId, userId, 'EDITOR');
  const r = await query<{ title: string }>('DELETE FROM cards WHERE id = $1 RETURNING title', [cardId]);
  await publish(boardId, userId, 'card:deleted', { boardId, cardId }, `deleted the card "${r.rows[0].title}"`);
}

export async function searchCards(userId: string, boardId: string, q: string) {
  await requireBoardRole(boardId, userId, 'VIEWER');
  // Escape LIKE wildcards so "50%" searches for the literal text.
  const pattern = `%${q.trim().replace(/[\\%_]/g, '\\$&')}%`;
  const r = await query(
    `SELECT ${CARD_COLUMNS} FROM cards
      WHERE board_id = $1 AND (title ILIKE $2 OR description ILIKE $2)
      ORDER BY updated_at DESC LIMIT 50`,
    [boardId, pattern],
  );
  return r.rows;
}

// ---------- comments ----------

export async function listComments(userId: string, cardId: string) {
  const boardId = await boardIdOfCard(cardId);
  await requireBoardRole(boardId, userId, 'VIEWER');
  const r = await query(
    `SELECT c.id, c.card_id AS "cardId", c.user_id AS "userId", u.name AS "userName",
            c.text, c.created_at AS "createdAt"
       FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.card_id = $1 ORDER BY c.created_at`,
    [cardId],
  );
  return r.rows;
}

export async function addComment(userId: string, cardId: string, text: string) {
  const boardId = await boardIdOfCard(cardId);
  await requireBoardRole(boardId, userId, 'EDITOR');
  const r = await query(
    `WITH ins AS (
       INSERT INTO comments (card_id, user_id, text) VALUES ($1, $2, $3)
       RETURNING id, card_id, user_id, text, created_at
     )
     SELECT ins.id, ins.card_id AS "cardId", ins.user_id AS "userId", u.name AS "userName",
            ins.text, ins.created_at AS "createdAt"
       FROM ins JOIN users u ON u.id = ins.user_id`,
    [cardId, userId, text.trim()],
  );
  const comment = r.rows[0];
  await publish(boardId, userId, 'comment:created', { boardId, comment }, 'commented on a card');
  return comment;
}
