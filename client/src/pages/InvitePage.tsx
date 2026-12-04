import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';

export default function InvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<{ email: string; role: string; boardTitle: string; acceptedAt: string | null } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.invitePreview(token).then(setInfo).catch((e) => setError(errorMessage(e)));
  }, [token]);

  async function accept() {
    try {
      const { boardId } = await api.acceptInvite(token);
      navigate(`/boards/${boardId}`, { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <main className="auth-wrap">
      <div className="card-panel auth">
        <h1>Board invitation</h1>
        {info && (
          <>
            <p>
              You were invited to join <strong>{info.boardTitle}</strong> as {info.role.toLowerCase()}.
            </p>
            <p className="muted">Sent to {info.email}</p>
            <button className="btn primary" onClick={accept} disabled={!!info.acceptedAt}>
              {info.acceptedAt ? 'Already accepted' : 'Accept invitation'}
            </button>
          </>
        )}
        {error && <div className="error">{error}</div>}
      </div>
    </main>
  );
}
