import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useBoard } from '../hooks/useBoard';
import { computeMove } from '../lib/position';
import { Card } from '../types';
import ListColumn from '../components/ListColumn';
import { CardView } from '../components/CardItem';
import CardModal from '../components/CardModal';
import MembersModal from '../components/MembersModal';
import ActivityPanel from '../components/ActivityPanel';

export default function BoardPage({ online }: { online: boolean }) {
  const { boardId = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { board, dispatch, error, presence, activity, connected, canEdit: roleCanEdit, isOwner, reload, onComment } = useBoard(
    boardId,
    user!.id,
  );
  const canEdit = roleCanEdit && online;

  const [openCard, setOpenCard] = useState<Card | null>(null);
  const [dragging, setDragging] = useState<Card | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [newList, setNewList] = useState('');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Set<string> | null>(null);
  const [actionError, setActionError] = useState('');

  // Pointer needs a few pixels of movement so a plain click still opens the card.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  // Debounced server-side search; non-matching cards are dimmed.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setMatches(null);
      return;
    }
    const t = setTimeout(() => {
      api.search(boardId, q).then((cards) => setMatches(new Set(cards.map((c) => c.id)))).catch(() => setMatches(null));
    }, 300);
    return () => clearTimeout(t);
  }, [query, boardId]);

  const allCards = useMemo(() => board?.lists.flatMap((l) => l.cards) ?? [], [board]);

  async function guarded(fn: () => Promise<unknown>) {
    setActionError('');
    try {
      await fn();
    } catch (e) {
      setActionError(errorMessage(e));
      reload();
    }
  }

  function onDragStart(e: DragStartEvent) {
    setDragging(allCards.find((c) => c.id === e.active.id) ?? null);
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    if (!board || !e.over) return;
    const activeId = String(e.active.id);
    const move = computeMove(board.lists, activeId, String(e.over.id));
    const card = allCards.find((c) => c.id === activeId);
    if (!move || !card) return;
    if (move.listId === card.listId && e.over.id === e.active.id) return;
    // Optimistic: show the move immediately, the server echo is idempotent.
    dispatch({ type: 'card:upsert', card: { ...card, ...move } });
    guarded(() => api.updateCard(activeId, move));
  }

  if (error) {
    return (
      <main className="center">
        <p className="error">{error}</p>
        <Link to="/" className="btn">Back to boards</Link>
      </main>
    );
  }
  if (!board) return <div className="center muted">Loading board…</div>;

  return (
    <main className="board-page">
      <div className="board-toolbar">
        <Link to="/" className="muted">← Boards</Link>
        <h2>{board.title}</h2>
        <span className={`dot ${connected ? 'live' : 'off'}`} title={connected ? 'Live' : 'Reconnecting…'} />
        <div className="presence" aria-label="People viewing">
          {presence.map((p) => (
            <span key={p.id} className="avatar" title={p.name + (p.id === user!.id ? ' (you)' : '')}>
              {p.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
        </div>
        <span className="spacer" />
        <input className="search" placeholder="Search cards…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search cards" />
        <button className="btn" onClick={() => setShowMembers(true)}>Members ({board.members.length})</button>
        <button className="btn" onClick={() => setShowActivity((v) => !v)}>Activity</button>
        {isOwner && online && (
          <button
            className="btn ghost danger"
            onClick={() => confirm('Delete this board for everyone?') && guarded(async () => { await api.deleteBoard(board.id); navigate('/'); })}
          >
            Delete
          </button>
        )}
      </div>
      {board.role === 'VIEWER' && <div className="notice">You have view-only access to this board.</div>}
      {actionError && <div className="error pad">{actionError}</div>}

      <div className="board-body">
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
          <div className="columns">
            {board.lists.map((l) => (
              <ListColumn
                key={l.id}
                list={l}
                canEdit={canEdit}
                matches={matches}
                onOpenCard={setOpenCard}
                onAddCard={(listId, title) => guarded(async () => dispatch({ type: 'card:upsert', card: await api.createCard(listId, title) }))}
                onRename={(listId, title) => guarded(async () => dispatch({ type: 'list:upsert', list: await api.renameList(listId, title) }))}
                onDelete={(listId) => guarded(async () => { await api.deleteList(listId); dispatch({ type: 'list:remove', listId }); })}
              />
            ))}
            {canEdit && (
              <form
                className="column new-list"
                onSubmit={(e) => {
                  e.preventDefault();
                  const t = newList.trim();
                  if (!t) return;
                  setNewList('');
                  guarded(async () => dispatch({ type: 'list:upsert', list: await api.createList(board.id, t) }));
                }}
              >
                <input value={newList} onChange={(e) => setNewList(e.target.value)} placeholder="+ Add another list" maxLength={200} />
              </form>
            )}
          </div>
          <DragOverlay>{dragging && <CardView card={dragging} dragging />}</DragOverlay>
        </DndContext>
        {showActivity && <ActivityPanel items={activity} />}
      </div>

      {openCard && (
        <CardModal
          key={openCard.id}
          card={allCards.find((c) => c.id === openCard.id) ?? openCard}
          canEdit={canEdit}
          onClose={() => setOpenCard(null)}
          onSaved={(card) => dispatch({ type: 'card:upsert', card })}
          onDeleted={(cardId) => dispatch({ type: 'card:remove', cardId })}
          subscribeComments={onComment}
        />
      )}
      {showMembers && (
        <MembersModal board={board} isOwner={isOwner} currentUserId={user!.id} onClose={() => setShowMembers(false)} onChanged={reload} />
      )}
    </main>
  );
}
