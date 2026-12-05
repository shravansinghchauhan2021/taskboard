import { FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { Board } from '../types';

interface Props {
  board: Board;
  isOwner: boolean;
  currentUserId: string;
  onClose: () => void;
  onChanged: () => void;
}

export default function MembersModal({ board, isOwner, currentUserId, onClose, onChanged }: Props) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setLink('');
    setCopied(false);
    try {
      const inv = await api.invite(board.id, email, role);
      setLink(`${window.location.origin}/invite/${inv.token}`);
      setMessage(`Invitation created for ${email}`);
      setEmail('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove(userId: string) {
    try {
      await api.removeMember(board.id, userId);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Members">
        <h3>Members</h3>
        <ul className="members">
          {board.members.map((m) => (
            <li key={m.userId}>
              <span>
                <strong>{m.name}</strong> <span className="muted">{m.email}</span>
              </span>
              <span className="row">
                <span className={`pill ${m.role.toLowerCase()}`}>{m.role.toLowerCase()}</span>
                {isOwner && m.role !== 'OWNER' && (
                  <button className="icon-btn" aria-label={`Remove ${m.name}`} onClick={() => remove(m.userId)}>×</button>
                )}
                {!isOwner && m.userId === currentUserId && (
                  <button className="btn ghost small" onClick={() => remove(m.userId)}>Leave</button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {isOwner && (
          <form onSubmit={invite}>
            <h4>Invite by email</h4>
            <div className="row">
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@example.com" />
              <select value={role} onChange={(e) => setRole(e.target.value as 'EDITOR' | 'VIEWER')} aria-label="Role">
                <option value="EDITOR">Editor</option>
                <option value="VIEWER">Viewer</option>
              </select>
              <button className="btn primary">Invite</button>
            </div>
            <small className="muted">They get an email with a link that expires in 7 days. You can also copy the link and send it yourself.</small>
          </form>
        )}
        {message && <div className="success">{message}</div>}
        {link && (
          <div className="row" style={{ marginTop: 8 }}>
            <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" />
            <button
              type="button"
              className="btn"
              onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}
            >
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        )}
        {error && <div className="error">{error}</div>}
        <button className="icon-btn close" onClick={onClose} aria-label="Close">×</button>
      </div>
    </div>
  );
}
