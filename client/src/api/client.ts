import axios from 'axios';
import { Activity, Board, BoardSummary, Card, Comment, List, User } from '../types';

const TOKEN_KEY = 'taskboard.token';

export const tokenStore = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (t: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, t);
    } catch {
      /* storage blocked: user will simply have to log in again */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export const http = axios.create({ baseURL: '/api' });

http.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Lets the app log the user out when the server says the token is no longer valid.
let onUnauthorized: () => void = () => undefined;
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);
http.interceptors.response.use(
  (r) => r,
  (err) => {
    const isAuthCall = String(err.config?.url ?? '').startsWith('/auth/');
    if (err.response?.status === 401 && !isAuthCall) onUnauthorized();
    return Promise.reject(err);
  },
);

export function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    return err.response?.data?.error ?? (err.code === 'ERR_NETWORK' ? 'You appear to be offline' : err.message);
  }
  return 'Something went wrong';
}

export const api = {
  signup: (b: { email: string; name: string; password: string }) =>
    http.post<{ user: User; token: string }>('/auth/signup', b).then((r) => r.data),
  login: (b: { email: string; password: string }) =>
    http.post<{ user: User; token: string }>('/auth/login', b).then((r) => r.data),
  me: () => http.get<{ user: User }>('/auth/me').then((r) => r.data.user),

  boards: () => http.get<BoardSummary[]>('/boards').then((r) => r.data),
  createBoard: (title: string) => http.post<BoardSummary>('/boards', { title }).then((r) => r.data),
  board: (id: string) => http.get<Board>(`/boards/${id}`).then((r) => r.data),
  renameBoard: (id: string, title: string) => http.patch(`/boards/${id}`, { title }),
  deleteBoard: (id: string) => http.delete(`/boards/${id}`),
  activity: (id: string) => http.get<Activity[]>(`/boards/${id}/activity`).then((r) => r.data),
  search: (id: string, q: string) => http.get<Card[]>(`/boards/${id}/search`, { params: { q } }).then((r) => r.data),
  invite: (id: string, email: string, role: 'EDITOR' | 'VIEWER') =>
    http.post(`/boards/${id}/invites`, { email, role }).then((r) => r.data),
  removeMember: (boardId: string, userId: string) => http.delete(`/boards/${boardId}/members/${userId}`),
  myInvites: () =>
    http.get<{ token: string; role: string; boardTitle: string; inviterName: string }[]>('/invites').then((r) => r.data),
  invitePreview: (token: string) =>
    http.get<{ email: string; role: string; boardTitle: string; acceptedAt: string | null }>(`/invites/${token}`).then((r) => r.data),
  acceptInvite: (token: string) => http.post<{ boardId: string }>(`/invites/${token}/accept`).then((r) => r.data),

  createList: (boardId: string, title: string) => http.post<List>(`/boards/${boardId}/lists`, { title }).then((r) => r.data),
  renameList: (id: string, title: string) => http.patch<List>(`/lists/${id}`, { title }).then((r) => r.data),
  deleteList: (id: string) => http.delete(`/lists/${id}`),

  createCard: (listId: string, title: string) => http.post<Card>(`/lists/${listId}/cards`, { title }).then((r) => r.data),
  updateCard: (id: string, patch: Partial<Pick<Card, 'title' | 'description' | 'dueDate' | 'listId' | 'position'>>) =>
    http.patch<Card>(`/cards/${id}`, patch).then((r) => r.data),
  deleteCard: (id: string) => http.delete(`/cards/${id}`),

  comments: (cardId: string) => http.get<Comment[]>(`/cards/${cardId}/comments`).then((r) => r.data),
  addComment: (cardId: string, text: string) => http.post<Comment>(`/cards/${cardId}/comments`, { text }).then((r) => r.data),
};
