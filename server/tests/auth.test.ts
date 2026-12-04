import request from 'supertest';
import { createApp } from '../src/app';
import { setup, teardown, makeUser, bearer } from './helpers';

const app = createApp({ apiLimit: 1000, authLimit: 1000 });

beforeAll(setup);
afterAll(teardown);

describe('health', () => {
  it('reports postgres and redis status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
  });
});

describe('auth', () => {
  it('signs up, rejects duplicates and logs in', async () => {
    const email = `dup-${Date.now()}@example.com`;
    const body = { email, name: 'Dup', password: 'password123' };

    const created = await request(app).post('/api/auth/signup').send(body);
    expect(created.status).toBe(201);
    expect(created.body.token).toBeTruthy();
    expect(created.body.user).not.toHaveProperty('password_hash');

    const dup = await request(app).post('/api/auth/signup').send({ ...body, email: email.toUpperCase() });
    expect(dup.status).toBe(409);

    const ok = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
    expect(ok.status).toBe(200);

    const bad = await request(app).post('/api/auth/login').send({ email, password: 'wrong-password' });
    expect(bad.status).toBe(401);
  });

  it('validates input', async () => {
    const res = await request(app).post('/api/auth/signup').send({ email: 'nope', name: '', password: '123' });
    expect(res.status).toBe(400);
  });

  it('protects routes and returns the current user', async () => {
    expect((await request(app).get('/api/boards')).status).toBe(401);
    expect((await request(app).get('/api/boards').set('Authorization', 'Bearer garbage')).status).toBe(401);

    const user = await makeUser(app);
    const me = await request(app).get('/api/auth/me').set(bearer(user));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(user.email);
  });

  it('rate limits repeated login attempts', async () => {
    const limited = createApp({ authLimit: 3 });
    const statuses: number[] = [];
    const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; // fresh counter per run
    for (let i = 0; i < 5; i++) {
      const r = await request(limited)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: 'x@example.com', password: 'whatever' });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses.slice(3)).toEqual([429, 429]);
  });
});
