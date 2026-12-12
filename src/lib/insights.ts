/**
 * Mood × money: how spending changes with mood. Everything is worked out on this device
 * from the decrypted diary; nothing here is ever sent anywhere.
 *
 * Rules: a day counts when it has a mood (average of that day's entries, rounded).
 * Spending on that day is the sum of its expenses (a day with a mood and no expenses = 0).
 * Groups need at least `minDays` days each, or we say "not enough data yet" — never guess.
 */
import { parseDate, todayStr } from './dates';
import { dailyMood } from './stats';
import type { Entry, Expense, Mood, SpendReason } from './types';

export type MoodGroup = 'low' | 'okay' | 'good';

export const MOOD_GROUPS: { group: MoodGroup; moods: Mood[]; label: string }[] = [
  { group: 'low', moods: [1, 2], label: 'Low mood' },
  { group: 'okay', moods: [3], label: 'Okay mood' },
  { group: 'good', moods: [4, 5], label: 'Good mood' },
];

/** Least days in a mood group before we compare it. */
export const MIN_DAYS = 5;
/** Least expenses with a reason in a group before we compare impulse shares. */
export const MIN_REASONED = 5;

export function moodGroupOf(m: Mood): MoodGroup {
  return m <= 2 ? 'low' : m === 3 ? 'okay' : 'good';
}

const isSpend = (x: Expense) => x.type === 'expense' && !x.deletedAt;

export interface GroupStat {
  group: MoodGroup;
  /** Days with this mood */
  days: number;
  /** Total spent on those days (minor units) */
  total: number;
  /** Average spent per day (minor units, rounded) */
  avgPerDay: number;
  /** Spending on those days that has a reason set */
  reasoned: number;
  reasonedCount: number;
  /** Spending marked "impulse" */
  impulse: number;
}

export interface CategoryShift {
  categoryId: string;
  /** Average per low-mood day */
  lowAvg: number;
  /** Average per good-mood day */
  goodAvg: number;
  /** lowAvg - goodAvg */
  diff: number;
  /** Percent change from good to low; null when good is 0 */
  pct: number | null;
}

export interface WeekdaySpend {
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
  days: number;
  avgPerDay: number;
}

export interface MoodMoney {
  /** Days in the range that have a mood */
  daysWithMood: number;
  groups: Record<MoodGroup, GroupStat>;
  /** Low and good both have at least `minDays` days */
  enough: boolean;
  /** Low vs good average daily spending, % (positive = more on low days). Null when not enough data or good is 0. */
  lowVsGoodPct: number | null;
  /** Categories ordered by how much more is spent on low days (only when `enough`) */
  categories: CategoryShift[];
  /** Impulse share of reasoned spending (0..1) on low and good days; null when too few reasons */
  impulse: { low: number; good: number } | null;
}

export interface MoodMoneyOptions {
  from?: string;
  to?: string;
  minDays?: number;
}

export function moodMoney(entries: Entry[], expenses: Expense[], opts: MoodMoneyOptions = {}): MoodMoney {
  const minDays = opts.minDays ?? MIN_DAYS;
  const to = opts.to ?? todayStr();
  const from = opts.from;
  const inRange = (d: string) => d <= to && (!from || d >= from);

  const moods = dailyMood(entries.filter((e) => !e.deletedAt && inRange(e.date)));

  // Spending per day (only days that have a mood matter).
  const byDay = new Map<string, Expense[]>();
  for (const x of expenses) {
    if (!isSpend(x) || !moods.has(x.date)) continue;
    const list = byDay.get(x.date) ?? [];
    list.push(x);
    byDay.set(x.date, list);
  }

  const empty = (group: MoodGroup): GroupStat => ({
    group,
    days: 0,
    total: 0,
    avgPerDay: 0,
    reasoned: 0,
    reasonedCount: 0,
    impulse: 0,
  });
  const groups: Record<MoodGroup, GroupStat> = { low: empty('low'), okay: empty('okay'), good: empty('good') };
  const catTotals: Record<'low' | 'good', Map<string, number>> = { low: new Map(), good: new Map() };

  for (const [date, mood] of moods) {
    const g = moodGroupOf(mood);
    const s = groups[g];
    s.days++;
    for (const x of byDay.get(date) ?? []) {
      s.total += x.amount;
      if (x.reason) {
        s.reasoned += x.amount;
        s.reasonedCount++;
        if (x.reason === 'impulse') s.impulse += x.amount;
      }
      if (g !== 'okay') catTotals[g].set(x.categoryId, (catTotals[g].get(x.categoryId) ?? 0) + x.amount);
    }
  }
  for (const s of Object.values(groups)) s.avgPerDay = s.days ? Math.round(s.total / s.days) : 0;

  const low = groups.low;
  const good = groups.good;
  const enough = low.days >= minDays && good.days >= minDays;

  let lowVsGoodPct: number | null = null;
  const categories: CategoryShift[] = [];
  if (enough) {
    if (good.total > 0) lowVsGoodPct = ((low.total / low.days - good.total / good.days) / (good.total / good.days)) * 100;
    const ids = new Set([...catTotals.low.keys(), ...catTotals.good.keys()]);
    for (const id of ids) {
      const lowAvg = Math.round((catTotals.low.get(id) ?? 0) / low.days);
      const goodAvg = Math.round((catTotals.good.get(id) ?? 0) / good.days);
      categories.push({
        categoryId: id,
        lowAvg,
        goodAvg,
        diff: lowAvg - goodAvg,
        pct: goodAvg > 0 ? ((lowAvg - goodAvg) / goodAvg) * 100 : null,
      });
    }
    categories.sort((a, b) => b.diff - a.diff || a.categoryId.localeCompare(b.categoryId));
  }

  const impulse =
    low.reasonedCount >= MIN_REASONED && good.reasonedCount >= MIN_REASONED && low.reasoned > 0 && good.reasoned > 0
      ? { low: low.impulse / low.reasoned, good: good.impulse / good.reasoned }
      : null;

  return { daysWithMood: moods.size, groups, enough, lowVsGoodPct, categories, impulse };
}

/**
 * Average spent per weekday, over every calendar day from the first expense in range to `to`
 * (days without spending count as 0). Null until each weekday has been seen at least `minWeeks` times.
 */
export function weekdaySpending(
  expenses: Expense[],
  opts: { from?: string; to?: string; minWeeks?: number } = {},
): WeekdaySpend[] | null {
  const to = opts.to ?? todayStr();
  const minWeeks = opts.minWeeks ?? 2;
  const spend = expenses.filter((x) => isSpend(x) && x.date <= to && (!opts.from || x.date >= opts.from));
  if (!spend.length) return null;
  const start = spend.reduce((m, x) => (x.date < m ? x.date : m), to);

  const totals = Array(7).fill(0) as number[];
  const days = Array(7).fill(0) as number[];
  const d = parseDate(start);
  const end = parseDate(to);
  for (let guard = 0; d <= end && guard < 40_000; guard++) {
    days[d.getDay()]++;
    d.setDate(d.getDate() + 1);
  }
  for (const x of spend) totals[parseDate(x.date).getDay()] += x.amount;
  if (Math.min(...days) < minWeeks) return null;
  return totals.map((t, weekday) => ({ weekday, days: days[weekday], avgPerDay: Math.round(t / days[weekday]) }));
}

// ---------------------------------------------------------------------------
// Spending reasons

export type ReasonKey = SpendReason | 'unset';

export const REASONS: { key: ReasonKey; label: string; emoji: string }[] = [
  { key: 'need', label: 'Needed it', emoji: '🧾' },
  { key: 'planned', label: 'Planned', emoji: '🗓️' },
  { key: 'want', label: 'Wanted it', emoji: '🛍️' },
  { key: 'impulse', label: 'Impulse', emoji: '⚡' },
  { key: 'unset', label: 'No reason given', emoji: '·' },
];

export interface ReasonTotal {
  key: ReasonKey;
  amount: number;
  count: number;
}

export function spendingReasons(
  expenses: Expense[],
  opts: { from?: string; to?: string } = {},
): { items: ReasonTotal[]; total: number; reasonedShare: number } {
  const acc = new Map<ReasonKey, ReasonTotal>(REASONS.map((r) => [r.key, { key: r.key, amount: 0, count: 0 }]));
  let total = 0;
  let reasoned = 0;
  for (const x of expenses) {
    if (!isSpend(x)) continue;
    if (opts.from && x.date < opts.from) continue;
    if (opts.to && x.date > opts.to) continue;
    const key: ReasonKey = x.reason ?? 'unset';
    const r = acc.get(key)!;
    r.amount += x.amount;
    r.count++;
    total += x.amount;
    if (x.reason) reasoned += x.amount;
  }
  return { items: [...acc.values()], total, reasonedShare: total ? reasoned / total : 0 };
}

// ---------------------------------------------------------------------------
// Plain-language findings

export interface SentenceHelpers {
  money: (minor: number) => string;
  categoryName: (id: string) => string;
}

const WEEKDAY_NAMES = Array.from({ length: 7 }, (_, i) =>
  // 2023-01-01 was a Sunday
  new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date(2023, 0, 1 + i, 12)),
);

export const weekdayName = (weekday: number) => WEEKDAY_NAMES[weekday];

/** Differences smaller than this (in %) are reported as "about the same". */
const SAME_PCT = 5;

export function moodMoneySentences(mm: MoodMoney, h: SentenceHelpers, weekdays?: WeekdaySpend[] | null): string[] {
  const out: string[] = [];
  if (mm.enough) {
    const { low, good } = mm.groups;
    if (mm.lowVsGoodPct === null) {
      if (low.total > 0) out.push('You spend more on low-mood days. On good days you hardly spend at all.');
    } else if (Math.abs(mm.lowVsGoodPct) < SAME_PCT) {
      out.push('Your mood barely changes your spending: low and good days cost about the same.');
    } else {
      const p = Math.round(Math.abs(mm.lowVsGoodPct));
      out.push(
        mm.lowVsGoodPct > 0
          ? `On low-mood days you spend ${p}% more than on good days (${h.money(low.avgPerDay)} vs ${h.money(good.avgPerDay)} a day).`
          : `On low-mood days you spend ${p}% less than on good days (${h.money(low.avgPerDay)} vs ${h.money(good.avgPerDay)} a day).`,
      );
    }
    const top = mm.categories[0];
    if (top && top.diff > 0) {
      out.push(`${h.categoryName(top.categoryId)} goes up most on low-mood days (+${h.money(top.diff)} a day on average).`);
    }
  }
  if (mm.impulse) {
    const l = Math.round(mm.impulse.low * 100);
    const g = Math.round(mm.impulse.good * 100);
    if (Math.abs(l - g) >= SAME_PCT) {
      out.push(`Impulse buys are ${l}% of your spending on low-mood days, and ${g}% on good days.`);
    }
  }
  if (weekdays) {
    const top = weekdays.reduce((a, b) => (b.avgPerDay > a.avgPerDay ? b : a));
    if (top.avgPerDay > 0) out.push(`You spend the most on ${weekdayName(top.weekday)}s (${h.money(top.avgPerDay)} on average).`);
  }
  return out;
}

/** How many more low/good days are needed before the comparison appears. */
export function daysStillNeeded(mm: MoodMoney, minDays = MIN_DAYS): { low: number; good: number } {
  return {
    low: Math.max(0, minDays - mm.groups.low.days),
    good: Math.max(0, minDays - mm.groups.good.days),
  };
}
