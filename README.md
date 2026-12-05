# TaskBoard: real-time collaborative task board

A Trello-style board where every change (a card created, moved or commented on) appears **instantly for everyone viewing the board**, with live presence, role-based access, email invites and an activity log.

![CI](https://github.com/shravansinghchauhan2021/taskboard/actions/workflows/ci.yml/badge.svg)

> **Live demo:** https://taskboard-7nb7.onrender.com
>
> Hosted on Render's free tier (Docker web service, managed PostgreSQL and Redis), so the first request after a period of inactivity can take about 50 seconds while the instance wakes up. Sign up with any email, create a board, then invite a second account from **Members**: the invitation appears on that user's "Your boards" page, and every change syncs live between both windows.

## Features

- **Auth:** sign-up / log-in with bcrypt-hashed passwords and JWTs
- **Boards, lists, cards:** drag-and-drop between and within lists, due dates, descriptions, search
- **Real-time sync:** Socket.IO pushes every change to all viewers; live presence avatars
- **Roles:** Owner / Editor / Viewer, enforced on every API route
- **Invites:** email invitations with expiring single-use tokens, sent by a background worker
- **Comments and activity log:** per-card comments, board-wide feed that updates live
- **Redis:** board cache, shared rate limiting, presence, and the Socket.IO adapter for multi-server scaling
- **PWA:** installable on Android/desktop; the last-loaded boards stay readable offline
- **Quality:** 16 API tests + 14 client tests, ESLint, GitHub Actions CI, Docker images

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React + TypeScript SPA / PWA]
  end
  UI -- "REST /api" --> API
  UI <-- "WebSocket (Socket.IO)" --> API
  subgraph Backend
    API[Express API + Socket.IO server]
    W[BullMQ worker]
  end
  API -- SQL --> PG[(PostgreSQL)]
  API -- "cache, rate limit, presence, pub/sub" --> R[(Redis)]
  API -- "enqueue email jobs" --> R
  R -- jobs --> W
  W -- SMTP --> M[Mail server / Mailpit]
```

**How a card move reaches other users:** the browser sends `PATCH /api/cards/:id`; the API checks the user's role, updates PostgreSQL, deletes the Redis cache entry for that board, writes an activity-log row, and emits `card:moved` to the board's Socket.IO room. Because the Socket.IO **Redis adapter** relays that event between servers, clients connected to *other* API instances receive it too.

## Tech stack

| Area | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, @dnd-kit, Socket.IO client, vite-plugin-pwa |
| Backend | Node.js, Express 5, TypeScript, Zod validation, pino logging |
| Database | PostgreSQL 16 (node-postgres, plain SQL migrations) |
| Cache / realtime | Redis, Socket.IO + Redis adapter, express-rate-limit (Redis store) |
| Background jobs | BullMQ worker, Nodemailer (Mailpit in development) |
| Testing | Jest + Supertest (API and sockets), Vitest (client) |
| DevOps | Docker, Docker Compose, GitHub Actions |

## Run it locally

**Prerequisites:** Node.js 22+, Docker Desktop.

```bash
# 1. Start PostgreSQL, Redis and Mailpit
docker compose up -d

# 2. API (terminal 1)
cd server
cp .env.example .env        # Windows: copy .env.example .env
npm install
npm run dev                 # runs migrations automatically, listens on :4000

# 3. Email worker (terminal 2)
cd server
npm run dev:worker

# 4. Web app (terminal 3)
cd client
npm install
npm run dev                 # http://localhost:5173
```

Invite emails land in the Mailpit inbox at http://localhost:8025.

### Run everything in containers

```bash
cp .env.example .env        # then edit the secrets
docker compose -f docker-compose.prod.yml up --build
# app: http://localhost:8080
```

### Tests

```bash
cd server && npm test       # needs `docker compose up -d` running
cd client && npm test
```

## Design decisions (and why)

- **Float positions for ordering.** Each list/card has a `position` number. Dropping a card between two others sets its position to the average of its neighbours, so a move updates **one row**, not every card below it.
- **Services layer.** Route handlers only parse input and return output; business rules and permission checks live in `services/`, so they are reusable and testable.
- **404, not 403, for non-members.** Boards you cannot access look like they do not exist.
- **Cache invalidation on write.** Board snapshots are cached for 60 s in Redis (visible in the `X-Cache: HIT/MISS` response header) and deleted by every mutation.
- **Idempotent client updates.** The reducer applies the same event twice safely, so an optimistic update and its socket echo never duplicate a card.
- **Email in a worker.** Invites are queued in BullMQ with retries and exponential back-off; a slow mail server never slows down an API request.
- **Presence in Redis.** Who is viewing a board is stored in a Redis hash, not process memory, so it stays correct across several API instances.
- **Parameterised SQL only.** No string-built queries, so no SQL injection.

## Load testing

```bash
# HTTP (k6): cached board reads under load
k6 run loadtests/http-load.js

# WebSockets: N concurrent clients, fan-out latency
cd loadtests && npm install && node socket-load.js 500
```

### Results (measured against the live deployment)

Run on 5 Dec 2026 from a home connection in India against the free Render instance (0.1 CPU, 512 MB), so every request includes roughly 340 ms of network round trip.

| Test | Setup | Result |
|---|---|---|
| WebSocket fan-out (`socket-load.js`) | 200 concurrent clients on one board, 20 cards created | 4,000 events delivered, p50 373 ms, p95 570 ms; all clients joined in 13.5 s |
| HTTP read, light load (`http-load-node.js`) | 10 concurrent users, 30 s | 828 requests, 0 failed, p50 340 ms, p95 476 ms |
| HTTP read, heavy load | 50 concurrent users, 30 s | 0 failed, about 50 req/s (requests queue on the 0.1-CPU free tier) |
| Redis cache (`cache-bench.js`) | 200-card board, cache miss vs hit | Server processing time p50 7.39 ms to 2.44 ms (67% lower, 3.0x faster); p95 43.2 ms to 4.8 ms |

The cache result uses the `Server-Timing` header (server processing only). End to end, the network round trip hides the difference, which is why the benchmark reports both.

## API overview

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/signup`, `/api/auth/login` | rate limited |
| GET | `/api/auth/me` | current user |
| GET / POST | `/api/boards` | list / create |
| GET / PATCH / DELETE | `/api/boards/:id` | read (cached), rename, delete (owner) |
| GET | `/api/boards/:id/activity`, `/search?q=` | |
| POST | `/api/boards/:id/invites` | owner; queues an email |
| POST | `/api/invites/:token/accept` | invited email only |
| POST / PATCH / DELETE | `/api/lists`, `/api/cards` | editor+ |
| GET / POST | `/api/cards/:id/comments` | |
| GET | `/api/health` | reports Postgres and Redis status |

Socket events: `board:join`, `board:leave`, `presence`, `card:created|updated|moved|deleted`, `list:created|updated|deleted`, `comment:created`, `activity:created`, `members:changed`.

## Project structure

```
server/   Express API, Socket.IO, BullMQ worker, SQL migrations, tests
client/   React app (pages, components, hooks, lib)
loadtests/  k6 and Node load-test scripts
docker-compose.yml        dev infrastructure (Postgres, Redis, Mailpit)
docker-compose.prod.yml   full stack in containers
.github/workflows/ci.yml  lint, test, build on every push
```

## Possible next steps

Offline edit queue with sync-on-reconnect, card assignees and labels, file attachments, board templates.
