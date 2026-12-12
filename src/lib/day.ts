/** Everything that happened on one calendar day: diary, money and notes. Pure functions (tested). */
import { addDays, parseDate, toDateStr } from './dates';
import type { Entry, Expense, Note, SpendReason, Transfer } from './types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written as YYYY-MM-DD (so 2026-02-30 is false). */
export function isValidDate(s: string | null | undefined): s is string {
  return !!s && DATE_RE.test(s) && toDateStr(parseDate(s)) === s;
}

/** The date to show: the one asked for when it is valid, otherwise today. */
export function normalizeDay(s: string | null | undefined, today: string): string {
  return isValidDate(s) ? s : today;
}

/** Previous and next day; `next` is null when it would be after today. */
export function dayNav(date: string, today: string): { prev: string; next: string | null } {
  const next = addDays(date, 1);
  return { prev: addDays(date, -1), next: next > today ? null : next };
}

export interface DayNote {
  note: Note;
  /** 'created' when it was made that day, otherwise 'edited'. */
  how: 'created' | 'edited';
}

export interface DayData {
  date: string;
  entries: Entry[];
  /** Expenses and income, in the order they were added. */
  money: Expense[];
  spent: number;
  earned: number;
  notes: DayNote[];
  transfers: Transfer[];
  /** True when nothing at all happened that day. */
  empty: boolean;
}

const live = <T extends { deletedAt?: number | null }>(r: T) => !r.deletedAt;
const localDay = (ts: number) => toDateStr(new Date(ts));

export function dayData(
  date: string,
  data: { entries: Entry[]; expenses: Expense[]; notes: Note[]; transfers: Transfer[] },
): DayData {
  const entries = data.entries
    .filter((e) => live(e) && e.date === date)
    .sort((a, b) => a.time.localeCompare(b.time) || a.createdAt - b.createdAt);
  const money = data.expenses.filter((x) => live(x) && x.date === date).sort((a, b) => a.createdAt - b.createdAt);
  let spent = 0;
  let earned = 0;
  for (const x of money) {
    if (x.type === 'income') earned += x.amount;
    else spent += x.amount;
  }
  const notes: DayNote[] = [];
  for (const n of data.notes) {
    if (!live(n)) continue;
    if (localDay(n.createdAt) === date) notes.push({ note: n, how: 'created' });
    else if (localDay(n.updatedAt) === date) notes.push({ note: n, how: 'edited' });
  }
  notes.sort((a, b) => b.note.updatedAt - a.note.updatedAt);
  const transfers = data.transfers.filter((t) => live(t) && t.date === date).sort((a, b) => a.createdAt - b.createdAt);
  return {
    date,
    entries,
    money,
    spent,
    earned,
    notes,
    transfers,
    empty: !entries.length && !money.length && !notes.length && !transfers.length,
  };
}

/** Labels for "why did I buy it" (kept local; matches the expense editor's choices). */
export const DAY_REASONS: Record<SpendReason, { emoji: string; label: string }> = {
  need: { emoji: '🧺', label: 'Need' },
  want: { emoji: '🎁', label: 'Want' },
  impulse: { emoji: '⚡', label: 'Impulse' },
  planned: { emoji: '📅', label: 'Planned' },
};
