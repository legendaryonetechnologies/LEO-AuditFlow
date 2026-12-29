import { addDays, differenceInCalendarDays, format, getDay, isValid, parseISO } from 'date-fns';
import type { Settings } from './types';

export const todayISO = (): string => format(new Date(), 'yyyy-MM-dd');
export const nowISO = (): string => new Date().toISOString();
export const shiftDate = (iso: string, days: number): string => format(addDays(parseISO(iso), days), 'yyyy-MM-dd');
export const daysBetween = (from: string, to: string): number => differenceInCalendarDays(parseISO(to), parseISO(from));
export const weekday = (iso: string): number => getDay(parseISO(iso));

export function isDateString(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && isValid(parseISO(v)) && format(parseISO(v), 'yyyy-MM-dd') === v;
}

export function formatDate(iso: string | null | undefined, settings: Settings): string {
  if (!iso) return '—';
  const d = parseISO(iso);
  return isValid(d) ? format(d, settings.display.dateFormat) : '—';
}

export function formatDateTime(iso: string | null | undefined, settings: Settings): string {
  if (!iso) return '—';
  const d = parseISO(iso);
  if (!isValid(d)) return '—';
  return format(d, `${settings.display.dateFormat}, ${settings.display.timeFormat === '12h' ? 'h:mm a' : 'HH:mm'}`);
}
