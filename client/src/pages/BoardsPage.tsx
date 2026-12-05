import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { BoardSummary } from '../types';

export default function BoardsPage() {
  const navigate = useNavigate();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [invites, setInvites] = useState<{ token: string; role: string; boardTitle: string; inviterName: string }[]>([]);

  useEffect(() => {
    api.boards().then(setBoards).catch((e) => { setError(errorMessage(e)); setBoards([]); });
  }, []);

  useEffect(() => {
    api.myInvites().then(setInvites).catch(() => setInvites([]));
  }, []);

  async function accept(token: string) {
    try {
      const { boardId } = await api.acceptInvite(token);
      navigate(`/boards/${boardId}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      const board = await api.createBoard(title);
      navigate(`/boards/${board.id}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <main className="page">
      <h2>Your boards</h2>
      <form className="row" onSubmit={create}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New board name…" maxLength={200} aria-label="New board name" />
        <button className="btn primary">Create board</button>
      </form>
      {invites.length > 0 && (
        <section aria-label="Pending invitations">
          <h3>Invitations</h3>
          {invites.map((i) => (
            <div key={i.token} className="row success" style={{ justifyContent: 'space-between' }}>
              <span>
                <strong>{i.inviterName}</strong> invited you to <strong>{i.boardTitle}</strong> as {i.role.toLowerCase()}
              </span>
              <button className="btn primary" onClick={() => accept(i.token)}>Accept</button>
            </div>
          ))}
        </section>
      )}
      {error && <div className="error">{error}</div>}
      {boards === null && <p className="muted">Loading…</p>}
      {boards?.length === 0 && <p className="muted">No boards yet. Create your first one above.</p>}
      <div className="grid">
        {boards?.map((b) => (
          <Link key={b.id} to={`/boards/${b.id}`} className="board-tile">
            <strong>{b.title}</strong>
            <span className={`pill ${b.role.toLowerCase()}`}>{b.role.toLowerCase()}</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
