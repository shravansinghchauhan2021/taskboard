// Opens N concurrent Socket.IO connections to one board and measures how long it
// takes for a card created over REST to reach every connected client.
//
//   cd loadtests && npm install
//   node socket-load.js                              (200 clients, localhost)
//   node socket-load.js 500 https://your-app.example.com
const { io } = require('socket.io-client');

const N = Number(process.argv[2] || 200);
const BASE = process.argv[3] || 'http://localhost:4000';
const json = { 'Content-Type': 'application/json' };

async function call(path, method, body, token) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { ...json, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

const percentile = (arr, p) => arr.slice().sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))];

(async () => {
  const email = `sock-${Date.now()}@example.com`;
  const { token } = await call('/auth/signup', 'POST', { email, name: 'Socket Load', password: 'password123' });
  const board = await call('/boards', 'POST', { title: 'Socket load' }, token);
  const detail = await call(`/boards/${board.id}`, 'GET', null, token);
  const listId = detail.lists[0].id;

  // Connect N clients (all as the same user: fine for measuring fan-out latency).
  const sockets = [];
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: N }, () =>
      new Promise((resolve, reject) => {
        const s = io(BASE, { auth: { token }, transports: ['websocket'], reconnection: false });
        s.on('connect', () => s.emit('board:join', board.id, (ok) => (ok ? resolve() : reject(new Error('join refused')))));
        s.on('connect_error', reject);
        sockets.push(s);
      }),
    ),
  );
  console.log(`${N} clients connected and joined in ${Date.now() - t0} ms`);

  // Create 20 cards; for each, measure the time until EVERY client has received it.
  const latencies = [];
  for (let i = 0; i < 20; i++) {
    const start = process.hrtime.bigint();
    const arrivals = sockets.map(
      (s) => new Promise((resolve) => s.once('card:created', () => resolve(Number(process.hrtime.bigint() - start) / 1e6))),
    );
    await call(`/lists/${listId}/cards`, 'POST', { title: `card ${i}` }, token);
    latencies.push(...(await Promise.all(arrivals)));
  }

  console.log(`delivered ${latencies.length} events (${N} clients x 20 cards)`);
  console.log(`latency ms  p50=${percentile(latencies, 50).toFixed(1)}  p95=${percentile(latencies, 95).toFixed(1)}  max=${Math.max(...latencies).toFixed(1)}`);
  sockets.forEach((s) => s.close());
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
