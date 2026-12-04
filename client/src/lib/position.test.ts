import { describe, expect, it } from 'vitest';
import { computeMove, positionBetween } from './position';
import { List } from '../types';

const card = (id: string, listId: string, position: number) => ({
  id,
  listId,
  position,
  title: id,
  description: '',
  dueDate: null,
  createdAt: '',
  updatedAt: '',
});

const lists: List[] = [
  { id: 'L1', title: 'To Do', position: 1000, cards: [card('a', 'L1', 1000), card('b', 'L1', 2000), card('c', 'L1', 3000)] },
  { id: 'L2', title: 'Done', position: 2000, cards: [card('x', 'L2', 1000)] },
  { id: 'L3', title: 'Empty', position: 3000, cards: [] },
];

describe('positionBetween', () => {
  it('averages neighbours', () => expect(positionBetween(1000, 2000)).toBe(1500));
  it('goes after the last card', () => expect(positionBetween(3000, undefined)).toBe(4000));
  it('goes before the first card', () => expect(positionBetween(undefined, 1000)).toBe(0));
  it('handles an empty list', () => expect(positionBetween()).toBe(1000));
});

describe('computeMove', () => {
  it('moves a card down inside a list (lands after the target)', () => {
    expect(computeMove(lists, 'a', 'b')).toEqual({ listId: 'L1', position: 2500 });
  });
  it('moves a card up inside a list (lands before the target)', () => {
    expect(computeMove(lists, 'c', 'a')).toEqual({ listId: 'L1', position: 0 });
  });
  it('moves a card to another list before a card', () => {
    expect(computeMove(lists, 'a', 'x')).toEqual({ listId: 'L2', position: 0 });
  });
  it('appends when dropped on an empty column', () => {
    expect(computeMove(lists, 'a', 'L3')).toEqual({ listId: 'L3', position: 1000 });
  });
  it('appends when dropped on a column background', () => {
    expect(computeMove(lists, 'a', 'L2')).toEqual({ listId: 'L2', position: 2000 });
  });
  it('returns null for unknown targets', () => {
    expect(computeMove(lists, 'a', 'nope')).toBeNull();
  });
});
