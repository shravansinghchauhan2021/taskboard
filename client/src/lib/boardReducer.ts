import { Board, Card, List } from '../types';

export type BoardAction =
  | { type: 'loaded'; board: Board }
  | { type: 'card:upsert'; card: Card }
  | { type: 'card:remove'; cardId: string }
  | { type: 'list:upsert'; list: Omit<List, 'cards'> & { cards?: Card[] } }
  | { type: 'list:remove'; listId: string }
  | { type: 'renamed'; title: string };

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

// Every action is idempotent: applying the same server event twice (once from our
// own optimistic update, once from the socket echo) gives the same board.
export function boardReducer(state: Board | null, action: BoardAction): Board | null {
  if (action.type === 'loaded') return action.board;
  if (!state) return state;

  switch (action.type) {
    case 'card:upsert': {
      const { card } = action;
      const lists = state.lists.map((l) => {
        const without = l.cards.filter((c) => c.id !== card.id);
        const cards = l.id === card.listId ? [...without, card].sort(byPosition) : without;
        return { ...l, cards };
      });
      return { ...state, lists };
    }
    case 'card:remove':
      return {
        ...state,
        lists: state.lists.map((l) => ({ ...l, cards: l.cards.filter((c) => c.id !== action.cardId) })),
      };
    case 'list:upsert': {
      const exists = state.lists.some((l) => l.id === action.list.id);
      const lists = exists
        ? state.lists.map((l) => (l.id === action.list.id ? { ...l, ...action.list, cards: l.cards } : l))
        : [...state.lists, { ...action.list, cards: action.list.cards ?? [] }];
      return { ...state, lists: lists.sort(byPosition) };
    }
    case 'list:remove':
      return { ...state, lists: state.lists.filter((l) => l.id !== action.listId) };
    case 'renamed':
      return { ...state, title: action.title };
  }
}
