import { List } from '../types';

// A card's position is a number. To drop a card between two others we use the
// average of their positions, so only the moved card is updated in the database
// (no renumbering of the whole list).
export function positionBetween(prev?: number, next?: number): number {
  if (prev !== undefined && next !== undefined) return (prev + next) / 2;
  if (prev !== undefined) return prev + 1000;
  if (next !== undefined) return next - 1000;
  return 1000;
}

export interface MoveResult {
  listId: string;
  position: number;
}

// Works out where a dragged card lands. `overId` is either a card id or a list id
// (dropping on an empty area of a column appends to that column).
export function computeMove(lists: List[], activeId: string, overId: string): MoveResult | null {
  const overList = lists.find((l) => l.id === overId);
  const overCardList = lists.find((l) => l.cards.some((c) => c.id === overId));
  const dest = overList ?? overCardList;
  if (!dest) return null;

  const rest = dest.cards.filter((c) => c.id !== activeId);
  let index = rest.length; // default: end of the list
  if (!overList) {
    // Index of the card we dropped on. Once the dragged card is removed from `rest`,
    // this index puts it AFTER the target when dragging down and BEFORE it when
    // dragging up inside the same list, which is how people expect it to behave.
    index = dest.cards.findIndex((c) => c.id === overId);
  }
  return { listId: dest.id, position: positionBetween(rest[index - 1]?.position, rest[index]?.position) };
}
