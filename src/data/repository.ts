import { parseDatabase } from '@/domain/schema';
import type { Database, ID } from '@/domain/types';
import { buildSeed } from './seed';

export const DB_KEY = 'leo-auditflow:db';
export const SESSION_KEY = 'leo-auditflow:session';
export const UI_KEY = 'leo-auditflow:ui';
const QUARANTINE_KEY = 'leo-auditflow:db-unreadable';

export interface LoadResult {
  db: Database;
  /** Set when stored data could not be used; it is preserved, not overwritten. */
  problem: string | null;
  /** False while unreadable data is still in place, so nothing replaces it silently. */
  writable: boolean;
}

export function load(storage: Storage = localStorage): LoadResult {
  let raw: string | null = null;
  try {
    raw = storage.getItem(DB_KEY);
  } catch {
    return { db: buildSeed(), problem: 'Browser storage is unavailable. Changes will not survive a reload.', writable: false };
  }
  if (raw === null) {
    const db = buildSeed();
    const saved = save(db, storage);
    return { db, problem: saved, writable: true };
  }
  let errors: string[];
  try {
    const parsed = parseDatabase(JSON.parse(raw));
    if (parsed.ok) return { db: parsed.db, problem: null, writable: true };
    errors = parsed.errors;
  } catch {
    errors = ['Stored data is not valid JSON.'];
  }
  try {
    storage.setItem(QUARANTINE_KEY, raw);
  } catch {
    /* quota: the original stays under DB_KEY because writing is disabled */
  }
  return {
    db: buildSeed(),
    problem: `Saved data could not be read (${errors[0]}). Sample data is shown; your stored data is left untouched until you reset or restore in Settings → Data.`,
    writable: false,
  };
}

export function save(db: Database, storage: Storage = localStorage): string | null {
  try {
    storage.setItem(DB_KEY, JSON.stringify(db));
    return null;
  } catch {
    return 'The browser could not save (storage may be full). The change was not applied.';
  }
}

export function quarantined(storage: Storage = localStorage): string | null {
  return storage.getItem(QUARANTINE_KEY);
}

export function loadSession(db: Database, storage: Storage = localStorage): ID {
  const stored = storage.getItem(SESSION_KEY);
  const user = db.users.find((u) => u.id === stored && u.active && !u.archived);
  return (user ?? db.users.find((u) => u.role === 'audit_manager' && u.active) ?? db.users[0]!).id;
}

export function exportBackup(db: Database): string {
  return JSON.stringify({ app: 'LEO AuditFlow', exportedAt: new Date().toISOString(), data: db }, null, 2);
}

export function readBackup(text: string): ReturnType<typeof parseDatabase> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['The file is not valid JSON.'] };
  }
  const wrapper = json as { app?: unknown; data?: unknown } | null;
  if (!wrapper || typeof wrapper !== 'object' || wrapper.app !== 'LEO AuditFlow')
    return { ok: false, errors: ['This is not a LEO AuditFlow backup file.'] };
  return parseDatabase(wrapper.data);
}
