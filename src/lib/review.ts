/** Weekly review: one week (Monday to Sunday) of writing, mood and money, worked out on this device. */
import { addDays, parseDate, toDateStr, todayStr } from './dates';
import { streaks, wordCount } from './stats';
import type { Entry, Expense, Mood, Note } from './types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Monday of the week that contains `date`. */
export function weekStart(date: string): string {
  const d = parseDate(date);
  const back = (d.getDay() + 6) % 7; // Monday = 0
  return addDays(date, -back);
}

export const weekDays = (start: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(start, i));

/** The week from `?week=`, snapped to its Monday; this week when missing, invalid or in the future. */
export function weekFromParam(param: string | null, today = todayStr()): string {
  const current = weekStart(today);
  if (!param || !DATE_RE.test(param) || Number.isNaN(parseDate(param).getTime())) return current;
  const w = weekStart(toDateStr(parseDate(param)));
  return w > current ? current : w;
}

const shortFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const longFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** "8 Dec – 14 Dec 2026" */
export function weekLabel(start: string): string {
  return `${shortFmt.format(parseDate(start))} – ${longFmt.format(parseDate(addDays(start, 6)))}`;
}

export interface CategoryAmount {
  categoryId: string;
  amount: number;
}

export interface WeekReview {
  start: string;
  end: string;
  isCurrent: boolean;
  entries: number;
  words: number;
  daysWritten: number;
  /** Writing streak as of the end of the week (or today, for this week) */
  streak: number;
  moodAvg: number | null;
  prevMoodAvg: number | null;
  /** One cell per day, Monday first */
  moodByDay: { date: string; mood: Mood | null }[];
  spent: number;
  prevSpent: number;
  /** % change vs the week before; null when the week before had no spending */
  spentChangePct: number | null;
  income: number;
  topCategories: CategoryAmount[];
  impulse: number;
  impulseCount: number;
  biggest: Expense | null;
  notesCreated: number;
  /** Favourite entries first, then the happiest; at most 3 */
  highlights: Entry[];
  /** Entries from earlier years written on the same days of the year */
  onThisWeek: Entry[];
  hasData: boolean;
}

function avg(nums: number[]): number | null {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

export function weekReview(
  entries: Entry[],
  expenses: Expense[],
  notes: Note[],
  start: string,
  today = todayStr(),
): WeekReview {
  const end = addDays(start, 6);
  const prevStart = addDays(start, -7);
  const prevEnd = addDays(start, -1);
  const live = entries.filter((e) => !e.deletedAt);
  const inWeek = (d: string) => d >= start && d <= end;
  const inPrev = (d: string) => d >= prevStart && d <= prevEnd;

  const week = live.filter((e) => inWeek(e.date));
  const words = week.reduce((s, e) => s + wordCount(e.title) + wordCount(e.body), 0);
  const ref = end < today ? end : today;
  const { current } = streaks(
    live.filter((e) => e.date <= ref).map((e) => e.date),
    ref,
  );

  const moodsOf = (list: Entry[]) => list.filter((e) => e.mood).map((e) => e.mood as number);
  const moodByDay = weekDays(start).map((date) => {
    const a = avg(moodsOf(week.filter((e) => e.date === date)));
    return { date, mood: a === null ? null : (Math.round(a) as Mood) };
  });

  const spend = expenses.filter((x) => x.type === 'expense' && !x.deletedAt);
  const weekSpend = spend.filter((x) => inWeek(x.date));
  const spent = weekSpend.reduce((s, x) => s + x.amount, 0);
  const prevSpent = spend.filter((x) => inPrev(x.date)).reduce((s, x) => s + x.amount, 0);
  const income = expenses
    .filter((x) => x.type === 'income' && !x.deletedAt && inWeek(x.date))
    .reduce((s, x) => s + x.amount, 0);

  const byCat = new Map<string, number>();
  for (const x of weekSpend) byCat.set(x.categoryId, (byCat.get(x.categoryId) ?? 0) + x.amount);
  const topCategories = [...byCat]
    .map(([categoryId, amount]) => ({ categoryId, amount }))
    .sort((a, b) => b.amount - a.amount || a.categoryId.localeCompare(b.categoryId))
    .slice(0, 3);

  const impulses = weekSpend.filter((x) => x.reason === 'impulse');
  const biggest = weekSpend.reduce<Expense | null>((b, x) => (!b || x.amount > b.amount ? x : b), null);

  const notesCreated = notes.filter((n) => !n.deletedAt && inWeek(toDateStr(new Date(n.createdAt)))).length;

  const highlights = [...week]
    .filter((e) => e.favorite || (e.mood ?? 0) >= 4)
    .sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        (b.mood ?? 0) - (a.mood ?? 0) ||
        b.date.localeCompare(a.date) ||
        b.updatedAt - a.updatedAt,
    )
    .slice(0, 3);

  const monthDays = new Set(weekDays(start).map((d) => d.slice(5)));
  const year = start.slice(0, 4);
  const onThisWeek = live
    .filter((e) => e.date.slice(0, 4) < year && monthDays.has(e.date.slice(5)))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);

  return {
    start,
    end,
    isCurrent: start === weekStart(today),
    entries: week.length,
    words,
    daysWritten: new Set(week.map((e) => e.date)).size,
    streak: current,
    moodAvg: avg(moodsOf(week)),
    prevMoodAvg: avg(moodsOf(live.filter((e) => inPrev(e.date)))),
    moodByDay,
    spent,
    prevSpent,
    spentChangePct: prevSpent > 0 ? ((spent - prevSpent) / prevSpent) * 100 : null,
    income,
    topCategories,
    impulse: impulses.reduce((s, x) => s + x.amount, 0),
    impulseCount: impulses.length,
    biggest,
    notesCreated,
    highlights,
    onThisWeek,
    hasData: week.length > 0 || weekSpend.length > 0 || income > 0 || notesCreated > 0,
  };
}

/** Text for the on-device summary: the week's entries, oldest first. */
export function weekText(entries: Entry[], start: string): string {
  const end = addDays(start, 6);
  return entries
    .filter((e) => !e.deletedAt && e.date >= start && e.date <= end && (e.title.trim() || e.body.trim()))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    .map((e) => [e.title.trim(), e.body.trim()].filter(Boolean).join('. '))
    .join('\n\n');
}
