import { describe, expect, it } from 'vitest';
import { boardReducer } from './boardReducer';
import { Board, Card } from '../types';

const card = (id: string, listId: string, position: number): Card => ({
  id,
  listId,
  position,
  title: id,
  description: '',
  dueDate: null,
  createdAt: '',
  updatedAt: '',
});

const base: Board = {
  id: 'b',
  title: 'Board',
  ownerId: 'u',
  role: 'OWNER',
  members: [],
  lists: [
    { id: 'L1', title: 'To Do', position: 1000, cards: [card('a', 'L1', 1000)] },
    { id: 'L2', title: 'Done', position: 2000, cards: [] },
  ],
};

describe('boardReducer', () => {
  it('adds a card once even if the same event arrives twice', () => {
    const once = boardReducer(base, { type: 'card:upsert', card: card('n', 'L1', 2000) });
    const twice = boardReducer(once, { type: 'card:upsert', card: card('n', 'L1', 2000) });
    expect(twice?.lists[0].cards.map((c) => c.id)).toEqual(['a', 'n']);
  });

  it('moves a card between lists and keeps lists sorted by position', () => {
    const moved = boardReducer(base, { type: 'card:upsert', card: card('a', 'L2', 500) });
    expect(moved?.lists[0].cards).toHaveLength(0);
    expect(moved?.lists[1].cards.map((c) => c.id)).toEqual(['a']);
  });

  it('removes cards and lists', () => {
    expect(boardReducer(base, { type: 'card:remove', cardId: 'a' })?.lists[0].cards).toHaveLength(0);
    expect(boardReducer(base, { type: 'list:remove', listId: 'L2' })?.lists).toHaveLength(1);
  });

  it('adds and renames lists', () => {
    const added = boardReducer(base, { type: 'list:upsert', list: { id: 'L3', title: 'QA', position: 3000 } });
    expect(added?.lists.map((l) => l.title)).toEqual(['To Do', 'Done', 'QA']);
    const renamed = boardReducer(added, { type: 'list:upsert', list: { id: 'L1', title: 'Backlog', position: 1000 } });
    expect(renamed?.lists[0].title).toBe('Backlog');
    expect(renamed?.lists[0].cards).toHaveLength(1);
  });
});
