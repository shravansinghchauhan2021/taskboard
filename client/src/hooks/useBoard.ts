import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api, errorMessage, tokenStore } from '../api/client';
import { boardReducer } from '../lib/boardReducer';
import { Activity, Card, Comment, PresenceUser } from '../types';

// Loads a board, keeps it in sync with the server over a WebSocket and exposes
// presence ("who is viewing") and the live activity feed.
export function useBoard(boardId: string, currentUserId: string) {
  const [board, dispatch] = useReducer(boardReducer, null);
  const [error, setError] = useState<string | null>(null);
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const commentListeners = useRef(new Set<(c: Comment) => void>());

  const reload = useCallback(async () => {
    try {
      dispatch({ type: 'loaded', board: await api.board(boardId) });
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [boardId]);

  useEffect(() => {
    reload();
    api.activity(boardId).then(setActivity).catch(() => undefined);

    const socket = io({ auth: { token: tokenStore.get() }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    const join = () => {
      setConnected(true);
      socket.emit('board:join', boardId);
    };
    socket.on('connect', join);
    socket.on('disconnect', () => setConnected(false));
    // After a reconnect we may have missed events, so fetch fresh state.
    socket.io.on('reconnect', reload);

    socket.on('presence', (p: { boardId: string; users: PresenceUser[] }) => {
      if (p.boardId === boardId) setPresence(p.users);
    });
    socket.on('card:created', (e: { card: Card }) => dispatch({ type: 'card:upsert', card: e.card }));
    socket.on('card:updated', (e: { card: Card }) => dispatch({ type: 'card:upsert', card: e.card }));
    socket.on('card:moved', (e: { card: Card }) => dispatch({ type: 'card:upsert', card: e.card }));
    socket.on('card:deleted', (e: { cardId: string }) => dispatch({ type: 'card:remove', cardId: e.cardId }));
    socket.on('list:created', (e) => dispatch({ type: 'list:upsert', list: e.list }));
    socket.on('list:updated', (e) => dispatch({ type: 'list:upsert', list: e.list }));
    socket.on('list:deleted', (e: { listId: string }) => dispatch({ type: 'list:remove', listId: e.listId }));
    socket.on('board:renamed', (e: { title: string }) => dispatch({ type: 'renamed', title: e.title }));
    socket.on('board:deleted', () => setError('This board was deleted'));
    socket.on('members:changed', reload);
    socket.on('comment:created', (e: { comment: Comment }) => commentListeners.current.forEach((fn) => fn(e.comment)));
    socket.on('activity:created', (a: Activity) => setActivity((prev) => [a, ...prev.filter((x) => x.id !== a.id)].slice(0, 50)));

    const listeners = commentListeners.current;
    return () => {
      socket.emit('board:leave', boardId);
      socket.close();
      listeners.clear();
    };
  }, [boardId, reload]);

  const onComment = useCallback((fn: (c: Comment) => void) => {
    commentListeners.current.add(fn);
    return () => commentListeners.current.delete(fn);
  }, []);

  const canEdit = board?.role === 'OWNER' || board?.role === 'EDITOR';
  const isOwner = board?.ownerId === currentUserId;

  return { board, dispatch, error, presence, activity, connected, canEdit, isOwner, reload, onComment };
}
