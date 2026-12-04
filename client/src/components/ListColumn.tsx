import { FormEvent, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Card, List } from '../types';
import CardItem from './CardItem';

interface Props {
  list: List;
  canEdit: boolean;
  matches: Set<string> | null; // card ids matching the current search, or null when not searching
  onAddCard: (listId: string, title: string) => Promise<void>;
  onRename: (listId: string, title: string) => void;
  onDelete: (listId: string) => void;
  onOpenCard: (card: Card) => void;
}

export default function ListColumn({ list, canEdit, matches, onAddCard, onRename, onDelete, onOpenCard }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: list.id });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(list.title);

  async function add(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setTitle('');
    await onAddCard(list.id, t);
  }

  function finishRename() {
    setEditing(false);
    const t = name.trim();
    if (t && t !== list.title) onRename(list.id, t);
    else setName(list.title);
  }

  return (
    <section className={`column${isOver ? ' over' : ''}`} aria-label={list.title}>
      <header className="column-head">
        {editing ? (
          <input
            autoFocus
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            onBlur={finishRename}
            onKeyDown={(e) => e.key === 'Enter' && finishRename()}
          />
        ) : (
          <h3 onDoubleClick={() => canEdit && setEditing(true)} title={canEdit ? 'Double-click to rename' : undefined}>
            {list.title} <span className="count">{list.cards.length}</span>
          </h3>
        )}
        {canEdit && (
          <button className="icon-btn" aria-label={`Delete list ${list.title}`} onClick={() => confirm(`Delete "${list.title}" and its cards?`) && onDelete(list.id)}>
            ×
          </button>
        )}
      </header>

      <div ref={setNodeRef} className="column-body">
        <SortableContext items={list.cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {list.cards.map((c) => (
            <CardItem key={c.id} card={c} canEdit={canEdit} dim={matches !== null && !matches.has(c.id)} onOpen={onOpenCard} />
          ))}
        </SortableContext>
      </div>

      {canEdit &&
        (adding ? (
          <form onSubmit={add} className="add-card">
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Card title…" maxLength={200} />
            <div className="row">
              <button className="btn primary small">Add</button>
              <button type="button" className="btn ghost small" onClick={() => setAdding(false)}>
                Done
              </button>
            </div>
          </form>
        ) : (
          <button className="add-btn" onClick={() => setAdding(true)}>
            + Add a card
          </button>
        ))}
    </section>
  );
}
