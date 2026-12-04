export type Role = 'OWNER' | 'EDITOR' | 'VIEWER';

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface Card {
  id: string;
  listId: string;
  title: string;
  description: string;
  position: number;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface List {
  id: string;
  title: string;
  position: number;
  cards: Card[];
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

export interface Board {
  id: string;
  title: string;
  ownerId: string;
  role: Role;
  members: Member[];
  lists: List[];
}

export interface BoardSummary {
  id: string;
  title: string;
  role: Role;
  createdAt: string;
}

export interface Activity {
  id: string;
  userId: string;
  userName: string;
  action: string;
  createdAt: string;
}

export interface Comment {
  id: string;
  cardId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface PresenceUser {
  id: string;
  name: string;
}
