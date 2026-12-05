// HTTP load test with no extra tools (Node 18+).
//   node http-load-node.js https://your-app.onrender.com 50 30
//                          base URL                       concurrency  seconds
// Signs up a user, creates a board with 100 cards, then N workers read the board in a loop.
// Remember: the API rate-limits each IP. Raise API_RATE_LIMIT on the server for the test.
const BASE = process.argv[2] || 'http://localhost:4000';
const CONCURRENCY = Number(process.argv[3] || 50);
const SECONDS = Number(process.argv[4] || 30);
const json = { 'Content-Type': 'application/json' };

async function call(path, method, body, token) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { ...json, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];

(async () => {
  const { token } = await call('/auth/signup', 'POST', { email: `http-${Date.now()}@example.com`, name: 'Load', password: 'password123' });
  const board = await call('/boards', 'POST', { title: 'HTTP load' }, token);
  const lists = [];
  for (let i = 0; i < 4; i++) lists.push(await call(`/boards/${board.id}/lists`, 'POST', { title: `List ${i}` }, token));
  for (const l of lists) for (let i = 0; i < 25; i++) await call(`/lists/${l.id}/cards`, 'POST', { title: `card ${i}` }, token);
  await call(`/boards/${board.id}`, 'GET', null, token); // warm the cache

  const lat = [];
  let ok = 0, failed = 0;
  const stop = Date.now() + SECONDS * 1000;
  const started = Date.now();
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (Date.now() < stop) {
        const t = performance.now();
        try {
          const res = await fetch(`${BASE}/api/boards/${board.id}`, { headers: { Authorization: `Bearer ${token}` } });
          await res.arrayBuffer();
          if (res.status === 200) { ok++; lat.push(performance.now() - t); } else failed++;
        } catch { failed++; }
      }
    }),
  );
  const secs = (Date.now() - started) / 1000;
  console.log(`concurrency=${CONCURRENCY}  duration=${secs.toFixed(0)}s  requests=${ok + failed}  failed=${failed} (${((failed / (ok + failed)) * 100).toFixed(2)}%)`);
  console.log(`throughput=${(ok / secs).toFixed(0)} req/s`);
  console.log(`latency ms  p50=${pct(lat, 50).toFixed(0)}  p95=${pct(lat, 95).toFixed(0)}  p99=${pct(lat, 99).toFixed(0)}`);
  console.log('Tip: if "failed" is large, you probably hit the rate limit (HTTP 429): raise API_RATE_LIMIT.');
})().catch((e) => { console.error(e); process.exit(1); });
