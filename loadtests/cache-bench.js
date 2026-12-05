// Measures how much the Redis board cache speeds up GET /boards/:id.
//   node cache-bench.js https://your-app.onrender.com
// MISS: a card is created before every read, which invalidates the cache.
// HIT:  the same read repeated with no change in between.
// Both go over the same network path, so the difference is server work (SQL joins vs one Redis GET).
const BASE = process.argv[2] || 'http://localhost:4000';
const ROUNDS = Number(process.argv[3] || 60);
const json = { 'Content-Type': 'application/json' };

async function call(path, method, body, token) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { ...json, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];

(async () => {
  const { token } = await (await call('/auth/signup', 'POST', { email: `cache-${Date.now()}@example.com`, name: 'Cache', password: 'password123' })).json();
  const board = await (await call('/boards', 'POST', { title: 'Cache bench' }, token)).json();
  const lists = [];
  for (let i = 0; i < 5; i++) lists.push(await (await call(`/boards/${board.id}/lists`, 'POST', { title: `List ${i}` }, token)).json());
  for (const l of lists) for (let i = 0; i < 40; i++) await call(`/lists/${l.id}/cards`, 'POST', { title: `card ${i}` }, token);

  const timeGet = async () => {
    const t = performance.now();
    const res = await call(`/boards/${board.id}`, 'GET', null, token);
    await res.arrayBuffer();
    return { ms: performance.now() - t, cache: res.headers.get('x-cache') };
  };
  await timeGet(); // warm connection

  const miss = [], hit = [];
  for (let i = 0; i < ROUNDS; i++) {
    await call(`/lists/${lists[0].id}/cards`, 'POST', { title: `bust ${i}` }, token); // invalidates cache
    const r = await timeGet();
    if (r.cache === 'MISS') miss.push(r.ms);
  }
  for (let i = 0; i < ROUNDS; i++) {
    const r = await timeGet();
    if (r.cache === 'HIT') hit.push(r.ms);
  }
  const m = median(miss), h = median(hit);
  console.log(`board size: 5 lists x 40 cards (+${ROUNDS} extra)`);
  console.log(`MISS (database)  n=${miss.length}  p50=${m.toFixed(0)} ms  p95=${pct(miss, 95).toFixed(0)} ms`);
  console.log(`HIT  (Redis)     n=${hit.length}  p50=${h.toFixed(0)} ms  p95=${pct(hit, 95).toFixed(0)} ms`);
  console.log(`cache reduces median response time by ${(((m - h) / m) * 100).toFixed(0)}%`);
})().catch((e) => { console.error(e); process.exit(1); });
