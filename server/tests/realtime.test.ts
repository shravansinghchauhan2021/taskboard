import http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { io as connect, Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { initSockets, closeSockets } from '../src/sockets';
import { setup, teardown, makeUser, bearer, TestUser } from './helpers';

const app = createApp({ apiLimit: 10000, authLimit: 10000 });
let server: http.Server;
let url: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  await setup();
  server = http.createServer(app);
  initSockets(server);
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeSockets();
  await new Promise((r) => server.close(r));
  await teardown();
});

function client(user: TestUser | null): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = connect(url, { auth: { token: user?.token ?? 'bad' }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}

const join = (s: Socket, boardId: string) =>
  new Promise<boolean>((resolve) => s.emit('board:join', boardId, resolve));

const once = <T>(s: Socket, event: string, pred: (p: T) => boolean = () => true) =>
  new Promise<T>((resolve) => {
    const handler = (p: T) => {
      if (pred(p)) {
        s.off(event, handler);
        resolve(p);
      }
    };
    s.on(event, handler);
  });

describe('real-time sync', () => {
  it('rejects unauthenticated sockets', async () => {
    await expect(client(null)).rejects.toThrow('Unauthorized');
  });

  it('pushes card changes and presence to everyone on the board', async () => {
    const alice = await makeUser(app, 'Alice');
    const bob = await makeUser(app, 'Bob');
    const board = (await request(app).post('/api/boards').set(bearer(alice)).send({ title: 'Live' })).body;
    const inv = await request(app).post(`/api/boards/${board.id}/invites`).set(bearer(alice)).send({ email: bob.email, role: 'EDITOR' });
    await request(app).post(`/api/invites/${inv.body.token}/accept`).set(bearer(bob));
    const lists = (await request(app).get(`/api/boards/${board.id}`).set(bearer(alice))).body.lists;

    const sa = await client(alice);
    const sb = await client(bob);
    expect(await join(sa, board.id)).toBe(true);

    const presence = once<{ users: { name: string }[] }>(sa, 'presence', (p) => p.users.length === 2);
    expect(await join(sb, board.id)).toBe(true);
    expect((await presence).users.map((u) => u.name).sort()).toEqual(['Alice', 'Bob']);

    // Bob creates a card over REST; Alice sees it instantly over the socket.
    const created = once<{ card: { title: string }; actorId: string }>(sa, 'card:created');
    await request(app).post(`/api/lists/${lists[0].id}/cards`).set(bearer(bob)).send({ title: 'Realtime!' });
    const evt = await created;
    expect(evt.card.title).toBe('Realtime!');
    expect(evt.actorId).toBe(bob.id);

    // Moving a card is pushed as card:moved.
    const card = evt.card as unknown as { id: string };
    const moved = once<{ card: { listId: string } }>(sa, 'card:moved');
    await request(app).patch(`/api/cards/${card.id}`).set(bearer(bob)).send({ listId: lists[1].id, position: 10 });
    expect((await moved).card.listId).toBe(lists[1].id);

    // Presence drops when Bob disconnects.
    const left = once<{ users: unknown[] }>(sa, 'presence', (p) => p.users.length === 1);
    sb.close();
    expect((await left).users).toHaveLength(1);
  });

  it('refuses to join a board you are not a member of', async () => {
    const owner = await makeUser(app);
    const stranger = await makeUser(app);
    const board = (await request(app).post('/api/boards').set(bearer(owner)).send({ title: 'Private' })).body;
    const s = await client(stranger);
    expect(await join(s, board.id)).toBe(false);
  });
});
