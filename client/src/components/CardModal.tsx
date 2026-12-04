import { FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { Card, Comment } from '../types';

interface Props {
  card: Card;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (card: Card) => void;
  onDeleted: (cardId: string) => void;
  subscribeComments: (fn: (c: Comment) => void) => () => void;
}

const toInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

export default function CardModal({ card, canEdit, onClose, onSaved, onDeleted, subscribeComments }: Props) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [due, setDue] = useState(toInput(card.dueDate));
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.comments(card.id).then(setComments).catch(() => undefined);
    // Comments from teammates arrive live over the socket.
    return subscribeComments((c) => {
      if (c.cardId === card.id) setComments((prev) => (prev.some((p) => p.id === c.id) ? prev : [...prev, c]));
    });
  }, [card.id, subscribeComments]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save() {
    setError('');
    try {
      const saved = await api.updateCard(card.id, {
        title: title.trim() || card.title,
        description,
        dueDate: due ? new Date(`${due}T00:00:00.000Z`).toISOString() : null,
      });
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function remove() {
    if (!confirm('Delete this card?')) return;
    try {
      await api.deleteCard(card.id);
      onDeleted(card.id);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function comment(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      const c = await api.addComment(card.id, text);
      setComments((prev) => (prev.some((p) => p.id === c.id) ? prev : [...prev, c]));
      setText('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Card details">
        <input className="modal-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} maxLength={200} aria-label="Card title" />
        <label>
          Description
          <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} disabled={!canEdit} placeholder="Add more detail…" />
        </label>
        <label>
          Due date
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} disabled={!canEdit} />
        </label>
        {error && <div className="error">{error}</div>}
        {canEdit && (
          <div className="row">
            <button className="btn primary" onClick={save}>Save</button>
            <button className="btn ghost danger" onClick={remove}>Delete card</button>
          </div>
        )}

        <h4>Comments</h4>
        <ul className="comments">
          {comments.map((c) => (
            <li key={c.id}>
              <strong>{c.userName}</strong> <span className="muted">{new Date(c.createdAt).toLocaleString()}</span>
              <p>{c.text}</p>
            </li>
          ))}
          {comments.length === 0 && <li className="muted">No comments yet.</li>}
        </ul>
        {canEdit && (
          <form className="row" onSubmit={comment}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment…" maxLength={2000} />
            <button className="btn">Send</button>
          </form>
        )}
        <button className="icon-btn close" onClick={onClose} aria-label="Close">×</button>
      </div>
    </div>
  );
}
