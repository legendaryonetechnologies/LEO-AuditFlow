import { create } from 'zustand';
import { can, DomainError, makeCtx, type Ctx } from '@/domain/actions/core';
import type { Database, ID, Permission, User } from '@/domain/types';
import { DB_KEY, load, loadSession, save, SESSION_KEY, UI_KEY } from './repository';
import { buildSeed } from './seed';

export interface Toast {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

interface UiPrefs {
  sidebarCollapsed: boolean;
  closedGroups: string[];
  readTasks: string[];
  /** Per-table search, filters, sort and hidden columns. */
  tables: Record<string, TablePrefs>;
}

export interface TablePrefs {
  search: string;
  filters: Record<string, string>;
  sort: { key: string; dir: 'asc' | 'desc' } | null;
  hidden: string[];
}

export type RunResult<T> = { ok: true; value: T } | { ok: false; error: DomainError };

interface State {
  db: Database;
  userId: ID;
  problem: string | null;
  writable: boolean;
  ui: UiPrefs;
  toasts: Toast[];
  run: <T>(fn: (ctx: Ctx) => T, success?: string) => RunResult<T>;
  switchUser: (id: ID) => void;
  replaceDatabase: (db: Database) => boolean;
  resetDemo: () => void;
  setUi: (patch: Partial<UiPrefs>) => void;
  toast: (tone: Toast['tone'], message: string) => void;
  dismiss: (id: number) => void;
}

const defaultUi: UiPrefs = { sidebarCollapsed: false, closedGroups: [], readTasks: [], tables: {} };

function loadUi(): UiPrefs {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}');
    return { ...defaultUi, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return defaultUi;
  }
}

const initial = load();
let toastId = 0;

export const useStore = create<State>()((set, get) => ({
  db: initial.db,
  userId: loadSession(initial.db),
  problem: initial.problem,
  writable: initial.writable,
  ui: loadUi(),
  toasts: [],

  /** Atomic mutation: the action works on a copy which is saved only if it completes. */
  run: (fn, success) => {
    const { db, userId, writable } = get();
    const draft = structuredClone(db);
    try {
      if (!writable) throw new DomainError('Saving is paused because stored data needs attention. See Settings → Data.');
      const user = draft.users.find((u) => u.id === userId);
      if (!user) throw new DomainError('Your demo session is no longer valid.');
      const value = fn(makeCtx(draft, user));
      const failure = save(draft);
      if (failure) throw new DomainError(failure);
      set({ db: draft });
      if (success) get().toast('success', success);
      return { ok: true, value };
    } catch (e) {
      if (!(e instanceof DomainError)) console.error(e);
      const error = e instanceof DomainError ? e : new DomainError('Something went wrong. No changes were saved.');
      get().toast('error', error.message);
      return { ok: false, error };
    }
  },

  switchUser: (id) => {
    localStorage.setItem(SESSION_KEY, id);
    set({ userId: id });
  },

  replaceDatabase: (db) => {
    const failure = save(db);
    if (failure) {
      get().toast('error', failure);
      return false;
    }
    set({ db, userId: loadSession(db), problem: null, writable: true });
    return true;
  },

  resetDemo: () => {
    const db = buildSeed();
    localStorage.removeItem(SESSION_KEY);
    if (get().replaceDatabase(db)) {
      get().setUi({ readTasks: [], tables: {} });
      get().toast('success', 'Demo data reset to a fresh sample set.');
    }
  },

  setUi: (patch) => {
    const ui = { ...get().ui, ...patch };
    try {
      localStorage.setItem(UI_KEY, JSON.stringify(ui));
    } catch {
      /* preferences are optional */
    }
    set({ ui });
  },

  toast: (tone, message) => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, tone, message }] }));
    setTimeout(() => get().dismiss(id), tone === 'error' ? 7000 : 4000);
  },

  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

// Keep other open tabs from overwriting newer data.
window.addEventListener('storage', (e) => {
  if (e.key !== DB_KEY) return;
  const next = load();
  if (next.writable) useStore.setState({ db: next.db });
});

export const useDb = (): Database => useStore((s) => s.db);
export const useUser = (): User => useStore((s) => s.db.users.find((u) => u.id === s.userId) ?? s.db.users[0]!);
export const useCan = (permission: Permission): boolean => {
  const db = useDb();
  return can(db, useUser(), permission);
};
export const useRun = () => useStore((s) => s.run);
