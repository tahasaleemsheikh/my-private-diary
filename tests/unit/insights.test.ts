import { describe, expect, it } from 'vitest';
import {
  MIN_DAYS,
  daysStillNeeded,
  moodGroupOf,
  moodMoney,
  moodMoneySentences,
  spendingReasons,
  weekdayName,
  weekdaySpending,
} from '../../src/lib/insights';
import { addDays } from '../../src/lib/dates';
import type { Entry, Expense, Mood, SpendReason } from '../../src/lib/types';

let n = 0;
function entry(date: string, mood: Mood | null, extra: Partial<Entry> = {}): Entry {
  return {
    id: 'e' + n++,
    kind: 'entry',
    createdAt: 1,
    updatedAt: 1,
    journalId: 'j',
    date,
    time: '10:00',
    title: '',
    body: '',
    mood,
    tags: [],
    photos: [],
    favorite: false,
    ...extra,
  };
}

function spend(date: string, amount: number, categoryId = 'food', reason: SpendReason | null = null, extra: Partial<Expense> = {}): Expense {
  return {
    id: 'x' + n++,
    kind: 'expense',
    createdAt: 1,
    updatedAt: 1,
    type: 'expense',
    amount,
    categoryId,
    date,
    note: '',
    method: null,
    reason,
    ...extra,
  };
}

const helpers = { money: (v: number) => `Rs ${v}`, categoryName: (id: string) => id[0].toUpperCase() + id.slice(1) };

/** `low` low-mood days spending `lowAmt` each, then `good` good-mood days spending `goodAmt` each. */
function sample(low: number, lowAmt: number, good: number, goodAmt: number, start = '2026-01-01') {
  const entries: Entry[] = [];
  const expenses: Expense[] = [];
  let d = start;
  for (let i = 0; i < low; i++) {
    entries.push(entry(d, i % 2 ? 1 : 2));
    if (lowAmt) expenses.push(spend(d, lowAmt));
    d = addDays(d, 1);
  }
  for (let i = 0; i < good; i++) {
    entries.push(entry(d, i % 2 ? 4 : 5));
    if (goodAmt) expenses.push(spend(d, goodAmt));
    d = addDays(d, 1);
  }
  return { entries, expenses, end: d };
}

describe('moodGroupOf', () => {
  it('groups moods into low, okay and good', () => {
    expect([1, 2, 3, 4, 5].map((m) => moodGroupOf(m as Mood))).toEqual(['low', 'low', 'okay', 'good', 'good']);
  });
});

describe('moodMoney', () => {
  it('compares average daily spending on low and good days', () => {
    const { entries, expenses, end } = sample(5, 1380, 5, 1000);
    const mm = moodMoney(entries, expenses, { to: end });
    expect(mm.enough).toBe(true);
    expect(mm.groups.low).toMatchObject({ days: 5, total: 6900, avgPerDay: 1380 });
    expect(mm.groups.good).toMatchObject({ days: 5, total: 5000, avgPerDay: 1000 });
    expect(Math.round(mm.lowVsGoodPct!)).toBe(38);
    expect(moodMoneySentences(mm, helpers)[0]).toBe(
      'On low-mood days you spend 38% more than on good days (Rs 1380 vs Rs 1000 a day).',
    );
  });

  it('says "not enough data" instead of guessing', () => {
    const { entries, expenses, end } = sample(4, 500, 10, 100);
    const mm = moodMoney(entries, expenses, { to: end });
    expect(mm.enough).toBe(false);
    expect(mm.lowVsGoodPct).toBeNull();
    expect(mm.categories).toEqual([]);
    expect(moodMoneySentences(mm, helpers)).toEqual([]);
    expect(daysStillNeeded(mm)).toEqual({ low: MIN_DAYS - 4, good: 0 });
  });

  it('counts a day with a mood and no spending as zero', () => {
    const { entries, expenses, end } = sample(5, 0, 5, 200);
    const mm = moodMoney(entries, expenses, { to: end });
    expect(mm.groups.low).toMatchObject({ days: 5, total: 0, avgPerDay: 0 });
    expect(Math.round(mm.lowVsGoodPct!)).toBe(-100);
    expect(moodMoneySentences(mm, helpers)[0]).toMatch(/spend 100% less/);
  });

  it('ignores income, deleted expenses, days without a mood and dates outside the range', () => {
    const { entries, expenses, end } = sample(5, 100, 5, 100);
    const extra = [
      spend('2026-01-01', 9999, 'food', null, { type: 'income' }),
      spend('2026-01-02', 9999, 'food', null, { deletedAt: 5 }),
      spend('2025-06-01', 9999), // no mood that day
      spend(addDays(end, 3), 9999),
    ];
    const mm = moodMoney([...entries, entry(addDays(end, 3), 1)], [...expenses, ...extra], { to: end });
    expect(mm.groups.low.total).toBe(500);
    expect(mm.groups.good.total).toBe(500);
    expect(moodMoneySentences(mm, helpers)[0]).toMatch(/about the same/);
  });

  it('uses the average of a day with several entries', () => {
    const mm = moodMoney([entry('2026-02-01', 1), entry('2026-02-01', 5), entry('2026-02-02', 2)], [], { to: '2026-02-05', minDays: 1 });
    expect(mm.groups.okay.days).toBe(1); // (1 + 5) / 2 = 3
    expect(mm.groups.low.days).toBe(1);
    expect(mm.daysWithMood).toBe(2);
  });

  it('finds the category that rises most on low-mood days', () => {
    const { entries, expenses, end } = sample(5, 100, 5, 100);
    const lowDays = entries.filter((e) => (e.mood ?? 0) <= 2).map((e) => e.date);
    const more = lowDays.map((d) => spend(d, 450, 'delivery'));
    const mm = moodMoney(entries, [...expenses, ...more], { to: end });
    expect(mm.categories[0]).toMatchObject({ categoryId: 'delivery', lowAvg: 450, goodAvg: 0, diff: 450, pct: null });
    expect(moodMoneySentences(mm, helpers)).toContain('Delivery goes up most on low-mood days (+Rs 450 a day on average).');
  });

  it('compares impulse shares only when enough expenses have a reason', () => {
    const { entries } = sample(5, 0, 5, 0);
    const days = entries.map((e) => e.date);
    const expenses = [
      ...days.slice(0, 5).map((d) => spend(d, 100, 'food', 'impulse')),
      ...days.slice(5).map((d, i) => spend(d, 100, 'food', i === 0 ? 'impulse' : 'need')),
    ];
    const mm = moodMoney(entries, expenses, { to: days[9] });
    expect(mm.impulse).toEqual({ low: 1, good: 0.2 });
    expect(moodMoneySentences(mm, helpers)).toContain('Impulse buys are 100% of your spending on low-mood days, and 20% on good days.');

    const few = moodMoney(entries, expenses.slice(0, 8), { to: days[9] });
    expect(few.impulse).toBeNull();
  });

  it('respects the from date', () => {
    const { entries, expenses, end } = sample(5, 100, 5, 100, '2026-01-01');
    const mm = moodMoney(entries, expenses, { from: '2026-01-06', to: end });
    expect(mm.groups.low.days).toBe(0);
    expect(mm.groups.good.days).toBe(5);
  });
});

describe('weekdaySpending', () => {
  it('averages over every calendar day, counting days without spending', () => {
    // 2026-01-05 is a Monday. Two full weeks; spend 700 every Saturday.
    const xs = [spend('2026-01-05', 70), spend('2026-01-10', 700), spend('2026-01-17', 700)];
    const w = weekdaySpending(xs, { to: '2026-01-18' })!;
    expect(w).toHaveLength(7);
    expect(w[6]).toEqual({ weekday: 6, days: 2, avgPerDay: 700 });
    expect(w[1]).toEqual({ weekday: 1, days: 2, avgPerDay: 35 });
    expect(w[3].avgPerDay).toBe(0);
    const s = moodMoneySentences(moodMoney([], [], { to: '2026-01-18' }), helpers, w);
    expect(s).toEqual([`You spend the most on ${weekdayName(6)}s (Rs 700 on average).`]);
  });

  it('waits for two of every weekday', () => {
    expect(weekdaySpending([spend('2026-01-05', 70)], { to: '2026-01-14' })).toBeNull();
    expect(weekdaySpending([], { to: '2026-01-14' })).toBeNull();
  });
});

describe('spendingReasons', () => {
  it('totals spending by reason within a range', () => {
    const xs = [
      spend('2026-03-01', 100, 'food', 'need'),
      spend('2026-03-02', 300, 'fun', 'impulse'),
      spend('2026-03-03', 50, 'fun', 'impulse'),
      spend('2026-03-04', 50),
      spend('2026-03-05', 999, 'pay', null, { type: 'income' }),
      spend('2026-02-01', 999, 'food', 'want'),
    ];
    const r = spendingReasons(xs, { from: '2026-03-01', to: '2026-03-31' });
    const by = Object.fromEntries(r.items.map((i) => [i.key, i]));
    expect(r.total).toBe(500);
    expect(by.impulse).toEqual({ key: 'impulse', amount: 350, count: 2 });
    expect(by.need.amount).toBe(100);
    expect(by.unset.amount).toBe(50);
    expect(by.want.amount).toBe(0);
    expect(r.reasonedShare).toBeCloseTo(0.9);
  });
});
