// k6 HTTP load test: logs in, then hammers the cached board endpoint.
//
//   k6 run http-load.js                       (against http://localhost:4000)
//   k6 run -e BASE_URL=https://your-app.example.com http-load.js
//
// Note: the API rate-limits each IP (300 requests/min by default). For a load test,
// start the server with a higher limit or run it from several IPs, otherwise you
// will measure the rate limiter (HTTP 429) instead of the API.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:4000';

export const options = {
  stages: [
    { duration: '20s', target: 50 },
    { duration: '40s', target: 200 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<200'],
  },
};

export function setup() {
  const email = `load-${Date.now()}@example.com`;
  const headers = { 'Content-Type': 'application/json' };
  const signup = http.post(`${BASE}/api/auth/signup`, JSON.stringify({ email, name: 'Load', password: 'password123' }), { headers });
  const token = signup.json('token');
  const auth = { ...headers, Authorization: `Bearer ${token}` };
  const board = http.post(`${BASE}/api/boards`, JSON.stringify({ title: 'Load test' }), { headers: auth }).json();
  return { auth, boardId: board.id };
}

export default function (data) {
  const res = http.get(`${BASE}/api/boards/${data.boardId}`, { headers: data.auth });
  check(res, { 'status 200': (r) => r.status === 200 });
  sleep(0.1);
}
