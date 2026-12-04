import { Activity } from '../types';

export default function ActivityPanel({ items }: { items: Activity[] }) {
  return (
    <aside className="activity" aria-label="Activity">
      <h3>Activity</h3>
      <ul>
        {items.map((a) => (
          <li key={a.id}>
            <strong>{a.userName}</strong> {a.action}
            <div className="muted">{new Date(a.createdAt).toLocaleString()}</div>
          </li>
        ))}
        {items.length === 0 && <li className="muted">Nothing yet.</li>}
      </ul>
    </aside>
  );
}
