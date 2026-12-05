import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate';
import { requireAuth } from '../middleware/auth';
import { HttpError } from '../utils/httpError';
import * as auth from '../services/auth';
import * as boards from '../services/boards';
import * as cards from '../services/cards';
import { query } from '../db/pool';
import { redis } from '../cache/redis';

const title = z.string().trim().min(1).max(200);

const signupSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(100),
});
const loginSchema = z.object({ email: z.string().trim().email(), password: z.string().min(1) });
const boardSchema = z.object({ title });
const listCreateSchema = z.object({ title });
const listUpdateSchema = z.object({ title: title.optional(), position: z.number().finite().optional() });
const cardCreateSchema = z.object({
  title,
  description: z.string().max(10000).optional(),
  dueDate: z.string().datetime().nullable().optional(),
});
const cardUpdateSchema = z.object({
  title: title.optional(),
  description: z.string().max(10000).optional(),
  dueDate: z.string().datetime().nullable().optional(),
  listId: z.string().uuid().optional(),
  position: z.number().finite().optional(),
});
const commentSchema = z.object({ text: z.string().trim().min(1).max(2000) });
const inviteSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(['EDITOR', 'VIEWER']).default('EDITOR'),
});

export const router = Router();

// ---------- health ----------
router.get('/health', async (_req, res) => {
  const [db, cache] = await Promise.allSettled([query('SELECT 1'), redis.ping()]);
  const ok = db.status === 'fulfilled' && cache.status === 'fulfilled';
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    postgres: db.status === 'fulfilled' ? 'up' : 'down',
    redis: cache.status === 'fulfilled' ? 'up' : 'down',
  });
});

// ---------- auth ----------
export const authRouter = Router();
authRouter.post('/signup', validate(signupSchema), async (req, res) => {
  res.status(201).json(await auth.signup(req.body));
});
authRouter.post('/login', validate(loginSchema), async (req, res) => {
  res.json(await auth.login(req.body));
});
authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ---------- everything below requires a logged-in user ----------
export const protectedRouter = Router();
protectedRouter.use(requireAuth);

// boards
protectedRouter.get('/boards', async (req, res) => {
  res.json(await boards.listBoards(req.user.id));
});
protectedRouter.post('/boards', validate(boardSchema), async (req, res) => {
  res.status(201).json(await boards.createBoard(req.user.id, req.body.title));
});
protectedRouter.get('/boards/:boardId', async (req, res) => {
  const started = process.hrtime.bigint();
  const { board, role, cacheHit } = await boards.getBoard(String(req.params.boardId), req.user.id);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  // Server-Timing: how long the server itself spent (excludes network), readable in browser DevTools too.
  res
    .set('X-Cache', cacheHit ? 'HIT' : 'MISS')
    .set('Server-Timing', `app;dur=${ms.toFixed(2)}`)
    .json({ ...board, role });
});
protectedRouter.patch('/boards/:boardId', validate(boardSchema), async (req, res) => {
  res.json(await boards.renameBoard(req.user.id, String(req.params.boardId), req.body.title));
});
protectedRouter.delete('/boards/:boardId', async (req, res) => {
  await boards.deleteBoard(req.user.id, String(req.params.boardId));
  res.status(204).end();
});
protectedRouter.get('/boards/:boardId/activity', async (req, res) => {
  res.json(await boards.getActivity(req.user.id, String(req.params.boardId)));
});
protectedRouter.get('/boards/:boardId/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (!q) throw new HttpError(400, 'Query parameter "q" is required');
  res.json(await cards.searchCards(req.user.id, String(req.params.boardId), q));
});
protectedRouter.delete('/boards/:boardId/members/:userId', async (req, res) => {
  await boards.removeMember(req.user.id, String(req.params.boardId), String(req.params.userId));
  res.status(204).end();
});
protectedRouter.post('/boards/:boardId/invites', validate(inviteSchema), async (req, res) => {
  const { email, role } = req.body;
  res.status(201).json(await boards.createInvite(req.user.id, String(req.params.boardId), email, role));
});

// invites
protectedRouter.get('/invites', async (req, res) => {
  res.json(await boards.myInvites(req.user.email));
});
protectedRouter.get('/invites/:token', async (req, res) => {
  res.json(await boards.getInvite(String(req.params.token)));
});
protectedRouter.post('/invites/:token/accept', async (req, res) => {
  res.json(await boards.acceptInvite(req.user.id, req.user.email, String(req.params.token)));
});

// lists
protectedRouter.post('/boards/:boardId/lists', validate(listCreateSchema), async (req, res) => {
  res.status(201).json(await cards.createList(req.user.id, String(req.params.boardId), req.body.title));
});
protectedRouter.patch('/lists/:listId', validate(listUpdateSchema), async (req, res) => {
  res.json(await cards.updateList(req.user.id, String(req.params.listId), req.body));
});
protectedRouter.delete('/lists/:listId', async (req, res) => {
  await cards.deleteList(req.user.id, String(req.params.listId));
  res.status(204).end();
});

// cards
protectedRouter.post('/lists/:listId/cards', validate(cardCreateSchema), async (req, res) => {
  res.status(201).json(await cards.createCard(req.user.id, String(req.params.listId), req.body));
});
protectedRouter.patch('/cards/:cardId', validate(cardUpdateSchema), async (req, res) => {
  res.json(await cards.updateCard(req.user.id, String(req.params.cardId), req.body));
});
protectedRouter.delete('/cards/:cardId', async (req, res) => {
  await cards.deleteCard(req.user.id, String(req.params.cardId));
  res.status(204).end();
});

// comments
protectedRouter.get('/cards/:cardId/comments', async (req, res) => {
  res.json(await cards.listComments(req.user.id, String(req.params.cardId)));
});
protectedRouter.post('/cards/:cardId/comments', validate(commentSchema), async (req, res) => {
  res.status(201).json(await cards.addComment(req.user.id, String(req.params.cardId), req.body.text));
});
