import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { BoardSummary } from '../types';

export default function BoardsPage() {
  const navigate = useNavigate();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.boards().then(setBoards).catch((e) => { setError(errorMessage(e)); setBoards([]); });
  }, []);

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
