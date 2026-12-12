import { addDays, addMonths, monthOf, todayStr } from './dates';
import type { Entry, Expense, Mood } from './types';

export const wordCount = (s: string): number => (s.trim().match(/\S+/g) ?? []).length;

/** Current streak counts back from today (or from yesterday if nothing is written today yet). */
export function streaks(dates: Iterable<string>, today = todayStr()): { current: number; longest: number } {
  const set = new Set(dates);
  let current = 0;
  let d = set.has(today) ? today : addDays(today, -1);
  while (set.has(d)) {
    current++;
    d = addDays(d, -1);
  }
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const s of [...set].sort()) {
    run = prev !== null && addDays(prev, 1) === s ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = s;
  }
  return { current, longest };
}

/** Entries written on today's month and day in earlier years, newest first. */
export function onThisDay(entries: Entry[], today = todayStr()): Entry[] {
  const md = today.slice(5);
  const year = today.slice(0, 4);
  return entries
    .filter((e) => e.date.slice(5) === md && e.date.slice(0, 4) < year)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export interface MoodStats {
  counts: Record<Mood, number>;
  total: number;
  average: number | null;
}

export function moodStats(entries: Entry[], from?: string, to?: string): MoodStats {
  const counts: Record<Mood, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let total = 0;
  for (const e of entries) {
    if (!e.mood) continue;
    if (from && e.date < from) continue;
    if (to && e.date > to) continue;
    counts[e.mood]++;
    sum += e.mood;
    total++;
  }
  return { counts, total, average: total ? sum / total : null };
}

/** Average mood per day, rounded to the nearest whole mood. */
export function dailyMood(entries: Entry[]): Map<string, Mood> {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const e of entries) {
    if (!e.mood) continue;
    const a = acc.get(e.date) ?? { sum: 0, n: 0 };
    a.sum += e.mood;
    a.n++;
    acc.set(e.date, a);
  }
  const out = new Map<string, Mood>();
  for (const [d, a] of acc) out.set(d, Math.round(a.sum / a.n) as Mood);
  return out;
}

export function topTags(entries: Entry[], n = 10): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const e of entries) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, n);
}

export function writingTotals(entries: Entry[]): { entries: number; words: number; days: number; photos: number } {
  const days = new Set<string>();
  let words = 0;
  let photos = 0;
  for (const e of entries) {
    days.add(e.date);
    words += wordCount(e.title) + wordCount(e.body);
    photos += e.photos.length;
  }
  return { entries: entries.length, words, days: days.size, photos };
}

// ---------------------------------------------------------------------------
// Money

export interface CategoryTotal {
  categoryId: string;
  amount: number;
  count: number;
}

export interface MonthSummary {
  spent: number;
  income: number;
  count: number;
  byCategory: CategoryTotal[];
}

export function monthSummary(expenses: Expense[], month: string): MonthSummary {
  let spent = 0;
  let income = 0;
  let count = 0;
  const by = new Map<string, CategoryTotal>();
  for (const x of expenses) {
    if (monthOf(x.date) !== month) continue;
    count++;
    if (x.type === 'income') {
      income += x.amount;
      continue;
    }
    spent += x.amount;
    const c = by.get(x.categoryId) ?? { categoryId: x.categoryId, amount: 0, count: 0 };
    c.amount += x.amount;
    c.count++;
    by.set(x.categoryId, c);
  }
  return { spent, income, count, byCategory: [...by.values()].sort((a, b) => b.amount - a.amount) };
}

export function monthlyTotals(
  expenses: Expense[],
  endMonth: string,
  n: number,
): { month: string; spent: number; income: number }[] {
  const months = Array.from({ length: n }, (_, i) => addMonths(endMonth, i - n + 1));
  const idx = new Map(months.map((m, i) => [m, i]));
  const out = months.map((month) => ({ month, spent: 0, income: 0 }));
  for (const x of expenses) {
    const i = idx.get(monthOf(x.date));
    if (i === undefined) continue;
    if (x.type === 'income') out[i].income += x.amount;
    else out[i].spent += x.amount;
  }
  return out;
}

/** Total spent per day for a month, used for "per day" averages. */
export function averagePerDay(spent: number, month: string, today = todayStr()): number {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const elapsed = month === monthOf(today) ? Number(today.slice(8)) : month < monthOf(today) ? days : 0;
  return elapsed ? Math.round(spent / elapsed) : 0;
}
