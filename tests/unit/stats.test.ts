import { describe, expect, it } from 'vitest';
import {
  averagePerDay,
  dailyMood,
  monthSummary,
  monthlyTotals,
  moodStats,
  onThisDay,
  streaks,
  topTags,
  wordCount,
  writingTotals,
} from '../../src/lib/stats';
import type { Entry, Expense, Mood } from '../../src/lib/types';

let n = 0;
function entry(date: string, extra: Partial<Entry> = {}): Entry {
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
    mood: null,
    tags: [],
    photos: [],
    favorite: false,
    ...extra,
  };
}

function money(date: string, amount: number, categoryId = 'food', type: Expense['type'] = 'expense'): Expense {
  return { id: 'x' + n++, kind: 'expense', createdAt: 1, updatedAt: 1, type, amount, categoryId, date, note: '', method: null };
}

describe('wordCount', () => {
  it('counts words', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('   ')).toBe(0);
    expect(wordCount('  hello   world \n foo ')).toBe(3);
    expect(wordCount('one')).toBe(1);
  });
});

describe('streaks', () => {
  it('counts a streak that includes today', () => {
    expect(streaks(['2026-12-10', '2026-12-11', '2026-12-12'], '2026-12-12')).toEqual({ current: 3, longest: 3 });
  });

  it('keeps the streak alive when today is not written yet', () => {
    expect(streaks(['2026-12-10', '2026-12-11'], '2026-12-12')).toEqual({ current: 2, longest: 2 });
  });

  it('resets after a missed day but remembers the longest', () => {
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06'];
    expect(streaks(dates, '2026-12-08')).toEqual({ current: 0, longest: 3 });
    expect(streaks(dates, '2026-12-07')).toEqual({ current: 2, longest: 3 });
  });

  it('handles duplicates, month and year boundaries', () => {
    const dates = ['2026-12-31', '2026-12-31', '2027-01-01', '2027-01-02'];
    expect(streaks(dates, '2027-01-02')).toEqual({ current: 3, longest: 3 });
    expect(streaks(['2026-02-28', '2026-03-01'], '2026-03-01').current).toBe(2);
  });

  it('is zero with no entries', () => {
    expect(streaks([], '2026-12-12')).toEqual({ current: 0, longest: 0 });
  });
});

describe('onThisDay', () => {
  it('finds entries from the same day in earlier years, newest first', () => {
    const es = [entry('2024-12-12'), entry('2026-12-12'), entry('2025-12-12'), entry('2025-12-11'), entry('2027-12-12')];
    expect(onThisDay(es, '2026-12-12').map((e) => e.date)).toEqual(['2025-12-12', '2024-12-12']);
  });
});

describe('mood', () => {
  const es = [
    entry('2026-12-01', { mood: 2 }),
    entry('2026-12-01', { mood: 5 }),
    entry('2026-12-02', { mood: 4 }),
    entry('2026-11-30', { mood: 1 }),
    entry('2026-12-03'),
  ];

  it('counts moods and averages them', () => {
    const s = moodStats(es);
    expect(s.counts).toEqual({ 1: 1, 2: 1, 3: 0, 4: 1, 5: 1 });
    expect(s.total).toBe(4);
    expect(s.average).toBe(3);
  });

  it('filters by date range', () => {
    const s = moodStats(es, '2026-12-01', '2026-12-31');
    expect(s.total).toBe(3);
    expect(s.average).toBeCloseTo(11 / 3);
  });

  it('has no average without moods', () => {
    expect(moodStats([entry('2026-01-01')]).average).toBeNull();
  });

  it('averages each day and rounds', () => {
    const d = dailyMood(es);
    expect(d.get('2026-12-01')).toBe(4 as Mood); // (2 + 5) / 2 = 3.5 -> 4
    expect(d.get('2026-12-02')).toBe(4);
    expect(d.has('2026-12-03')).toBe(false);
  });
});

describe('tags and totals', () => {
  it('ranks tags by use', () => {
    const es = [entry('2026-01-01', { tags: ['work', 'family'] }), entry('2026-01-02', { tags: ['work'] }), entry('2026-01-03', { tags: ['art'] })];
    expect(topTags(es, 2)).toEqual([
      { tag: 'work', count: 2 },
      { tag: 'art', count: 1 },
    ]);
  });

  it('adds up writing totals', () => {
    const es = [
      entry('2026-01-01', { title: 'Two words', body: 'three more words', photos: [{ id: 'p', w: 1, h: 1 }] }),
      entry('2026-01-01', { body: 'one' }),
      entry('2026-01-02'),
    ];
    expect(writingTotals(es)).toEqual({ entries: 3, words: 6, days: 2, photos: 1 });
  });
});

describe('money', () => {
  const xs = [
    money('2026-12-01', 1000, 'food'),
    money('2026-12-05', 3000, 'rent'),
    money('2026-12-09', 500, 'food'),
    money('2026-12-10', 50000, 'salary', 'income'),
    money('2026-11-20', 700, 'food'),
    money('2026-10-02', 200, 'fun'),
  ];

  it('summarises a month', () => {
    const s = monthSummary(xs, '2026-12');
    expect(s.spent).toBe(4500);
    expect(s.income).toBe(50000);
    expect(s.count).toBe(4);
    expect(s.byCategory).toEqual([
      { categoryId: 'rent', amount: 3000, count: 1 },
      { categoryId: 'food', amount: 1500, count: 2 },
    ]);
  });

  it('is empty for a month without data', () => {
    expect(monthSummary(xs, '2025-01')).toEqual({ spent: 0, income: 0, count: 0, byCategory: [] });
  });

  it('totals the last N months, oldest first', () => {
    expect(monthlyTotals(xs, '2026-12', 3)).toEqual([
      { month: '2026-10', spent: 200, income: 0 },
      { month: '2026-11', spent: 700, income: 0 },
      { month: '2026-12', spent: 4500, income: 50000 },
    ]);
    expect(monthlyTotals(xs, '2027-01', 2).map((m) => m.month)).toEqual(['2026-12', '2027-01']);
  });

  it('averages spending per day so far', () => {
    expect(averagePerDay(3100, '2026-12', '2026-12-10')).toBe(310);
    expect(averagePerDay(3000, '2026-11', '2026-12-10')).toBe(100);
    expect(averagePerDay(3000, '2027-01', '2026-12-10')).toBe(0);
  });
});
