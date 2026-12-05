import request from 'supertest';
import { createApp } from '../src/app';
import { setup, teardown, makeUser, bearer, TestUser } from './helpers';
import { getEmailQueue } from '../src/queues/email';

const app = createApp({ apiLimit: 10000, authLimit: 10000 });

beforeAll(setup);
afterAll(teardown);

async function newBoard(user: TestUser, title = 'Sprint') {
  const res = await request(app).post('/api/boards').set(bearer(user)).send({ title });
  expect(res.status).toBe(201);
  return res.body as { id: string };
}

describe('boards, lists and cards', () => {
  it('creates a board with three default lists', async () => {
    const owner = await makeUser(app);
    const { id } = await newBoard(owner);
    const res = await request(app).get(`/api/boards/${id}`).set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('OWNER');
    expect(res.body.lists.map((l: { title: string }) => l.title)).toEqual(['To Do', 'In Progress', 'Done']);
  });

  it('serves the board from the Redis cache and invalidates it on change', async () => {
    const owner = await makeUser(app);
    const { id } = await newBoard(owner);
    const first = await request(app).get(`/api/boards/${id}`).set(bearer(owner));
    const second = await request(app).get(`/api/boards/${id}`).set(bearer(owner));
    expect(first.headers['x-cache']).toBe('MISS');
    expect(second.headers['x-cache']).toBe('HIT');

    const todo = first.body.lists[0].id;
    await request(app).post(`/api/lists/${todo}/cards`).set(bearer(owner)).send({ title: 'Write tests' });
    const third = await request(app).get(`/api/boards/${id}`).set(bearer(owner));
    expect(third.headers['x-cache']).toBe('MISS');
    expect(third.body.lists[0].cards).toHaveLength(1);
  });

  it('creates, edits, moves and deletes cards', async () => {
    const owner = await makeUser(app);
    const { id } = await newBoard(owner);
    const board = (await request(app).get(`/api/boards/${id}`).set(bearer(owner))).body;
    const [todo, doing] = board.lists;

    const card = (
      await request(app).post(`/api/lists/${todo.id}/cards`).set(bearer(owner)).send({ title: 'Design schema' })
    ).body;
    expect(card.position).toBe(1000);

    const second = (
      await request(app).post(`/api/lists/${todo.id}/cards`).set(bearer(owner)).send({ title: 'Build API' })
    ).body;
    expect(second.position).toBe(2000);

    const edited = await request(app)
      .patch(`/api/cards/${card.id}`)
      .set(bearer(owner))
      .send({ description: 'ER diagram', dueDate: '2030-01-01T00:00:00.000Z' });
    expect(edited.body.description).toBe('ER diagram');
    expect(edited.body.dueDate).toContain('2030-01-01');

    const cleared = await request(app).patch(`/api/cards/${card.id}`).set(bearer(owner)).send({ dueDate: null });
    expect(cleared.body.dueDate).toBeNull();
    expect(cleared.body.description).toBe('ER diagram'); // untouched fields survive

    // drop the second card between nothing and the first: midpoint positioning
    const moved = await request(app)
      .patch(`/api/cards/${second.id}`)
      .set(bearer(owner))
      .send({ listId: doing.id, position: 500.5 });
    expect(moved.body.listId).toBe(doing.id);
    expect(moved.body.position).toBe(500.5);

    const search = await request(app).get(`/api/boards/${id}/search?q=design`).set(bearer(owner));
    expect(search.body.map((c: { id: string }) => c.id)).toEqual([card.id]);

    expect((await request(app).delete(`/api/cards/${card.id}`).set(bearer(owner))).status).toBe(204);
    const after = (await request(app).get(`/api/boards/${id}`).set(bearer(owner))).body;
    expect(after.lists[0].cards).toHaveLength(0);
    expect(after.lists[1].cards).toHaveLength(1);
  });

  it('rejects moving a card to a list on another board', async () => {
    const owner = await makeUser(app);
    const a = await newBoard(owner, 'A');
    const b = await newBoard(owner, 'B');
    const boardA = (await request(app).get(`/api/boards/${a.id}`).set(bearer(owner))).body;
    const boardB = (await request(app).get(`/api/boards/${b.id}`).set(bearer(owner))).body;
    const card = (
      await request(app).post(`/api/lists/${boardA.lists[0].id}/cards`).set(bearer(owner)).send({ title: 'x' })
    ).body;
    const res = await request(app)
      .patch(`/api/cards/${card.id}`)
      .set(bearer(owner))
      .send({ listId: boardB.lists[0].id });
    expect(res.status).toBe(400);
  });

  it('manages lists and comments, and records activity', async () => {
    const owner = await makeUser(app, 'Olivia');
    const { id } = await newBoard(owner);
    const list = (await request(app).post(`/api/boards/${id}/lists`).set(bearer(owner)).send({ title: 'Review' })).body;
    expect(list.position).toBe(4000);
    const renamed = await request(app).patch(`/api/lists/${list.id}`).set(bearer(owner)).send({ title: 'QA' });
    expect(renamed.body.title).toBe('QA');

    const card = (await request(app).post(`/api/lists/${list.id}/cards`).set(bearer(owner)).send({ title: 'c' })).body;
    const comment = await request(app).post(`/api/cards/${card.id}/comments`).set(bearer(owner)).send({ text: 'Looks good' });
    expect(comment.status).toBe(201);
    expect(comment.body.userName).toBe('Olivia');
    const comments = await request(app).get(`/api/cards/${card.id}/comments`).set(bearer(owner));
    expect(comments.body).toHaveLength(1);

    const activity = (await request(app).get(`/api/boards/${id}/activity`).set(bearer(owner))).body;
    expect(activity.map((a: { action: string }) => a.action)).toEqual(
      expect.arrayContaining(['commented on a card', 'added the list "Review"']),
    );
  });
});

describe('access control', () => {
  it('hides boards from non-members', async () => {
    const owner = await makeUser(app);
    const stranger = await makeUser(app);
    const { id } = await newBoard(owner);
    expect((await request(app).get(`/api/boards/${id}`).set(bearer(stranger))).status).toBe(404);
    expect((await request(app).get('/api/boards').set(bearer(stranger))).body).toEqual([]);
    expect((await request(app).get('/api/boards/not-a-uuid').set(bearer(owner))).status).toBe(404);
  });

  it('invites, enforces roles, and accepts invites only for the right email', async () => {
    const owner = await makeUser(app);
    const viewer = await makeUser(app);
    const other = await makeUser(app);
    const { id } = await newBoard(owner);
    const todo = (await request(app).get(`/api/boards/${id}`).set(bearer(owner))).body.lists[0].id;

    const invite = await request(app)
      .post(`/api/boards/${id}/invites`)
      .set(bearer(owner))
      .send({ email: viewer.email, role: 'VIEWER' });
    expect(invite.status).toBe(201);

    // an email job was queued for the worker
    const jobs = await getEmailQueue().getJobs(['waiting', 'delayed', 'active']);
    expect(jobs.some((j) => j.data.to === viewer.email)).toBe(true);

    const token = invite.body.token;
    const pending = await request(app).get('/api/invites').set(bearer(viewer));
    expect(pending.status).toBe(200);
    expect(pending.body.map((i: { token: string }) => i.token)).toContain(token);
    expect((await request(app).get('/api/invites').set(bearer(other))).body).toEqual([]);
    expect((await request(app).post(`/api/invites/${token}/accept`).set(bearer(other))).status).toBe(403);
    expect((await request(app).post(`/api/invites/${token}/accept`).set(bearer(viewer))).status).toBe(200);
    expect((await request(app).post(`/api/invites/${token}/accept`).set(bearer(viewer))).status).toBe(410);

    const board = await request(app).get(`/api/boards/${id}`).set(bearer(viewer));
    expect(board.status).toBe(200);
    expect(board.body.role).toBe('VIEWER');
    expect(board.body.members).toHaveLength(2);

    // viewers can read but not write
    expect((await request(app).post(`/api/lists/${todo}/cards`).set(bearer(viewer)).send({ title: 'no' })).status).toBe(403);
    expect((await request(app).post(`/api/boards/${id}/invites`).set(bearer(viewer)).send({ email: 'a@b.co' })).status).toBe(403);
    expect((await request(app).delete(`/api/boards/${id}`).set(bearer(viewer))).status).toBe(403);

    // owner can delete the board; viewer then loses access
    expect((await request(app).delete(`/api/boards/${id}`).set(bearer(owner))).status).toBe(204);
    expect((await request(app).get(`/api/boards/${id}`).set(bearer(viewer))).status).toBe(404);
  });

  it('lets an owner remove a member but never the owner', async () => {
    const owner = await makeUser(app);
    const member = await makeUser(app);
    const { id } = await newBoard(owner);
    const inv = await request(app).post(`/api/boards/${id}/invites`).set(bearer(owner)).send({ email: member.email, role: 'EDITOR' });
    await request(app).post(`/api/invites/${inv.body.token}/accept`).set(bearer(member));
    expect((await request(app).delete(`/api/boards/${id}/members/${owner.id}`).set(bearer(member))).status).toBe(403);
    expect((await request(app).delete(`/api/boards/${id}/members/${owner.id}`).set(bearer(owner))).status).toBe(400);
    expect((await request(app).delete(`/api/boards/${id}/members/${member.id}`).set(bearer(owner))).status).toBe(204);
  });
});
