import { describe, expect, it } from 'vitest';
import { weekDays, weekFromParam, weekLabel, weekReview, weekStart, weekText } from '../../src/lib/review';
import type { Entry, Expense, Note, SpendReason } from '../../src/lib/types';

let n = 0;
function entry(date: string, extra: Partial<Entry> = {}): Entry {
  return {
    id: 'e' + n++,
    kind: 'entry',
    createdAt: 1,
    updatedAt: n,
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

function note(createdAt: number, extra: Partial<Note> = {}): Note {
  return { id: 'n' + n++, kind: 'note', createdAt, updatedAt: createdAt, title: '', body: '', pinned: false, color: 'default', checklist: null, ...extra };
}

// 2026-12-07 is a Monday.
const MON = '2026-12-07';

describe('weeks', () => {
  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-07')).toBe(MON);
    expect(weekStart('2026-12-10')).toBe(MON);
    expect(weekStart('2026-12-13')).toBe(MON); // Sunday
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(weekDays(MON)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  });

  it('reads ?week=, snapping to Monday and never going into the future', () => {
    const today = '2026-12-12';
    expect(weekFromParam(null, today)).toBe(MON);
    expect(weekFromParam('nonsense', today)).toBe(MON);
    expect(weekFromParam('2026-11-26', today)).toBe('2026-11-23');
    expect(weekFromParam('2027-03-01', today)).toBe(MON);
  });

  it('labels a week', () => {
    expect(weekLabel(MON)).toMatch(/7/);
    expect(weekLabel(MON)).toMatch(/13/);
    expect(weekLabel(MON)).toMatch(/2026/);
  });
});

describe('weekReview', () => {
  const today = '2026-12-12';

  it('sums up writing, mood and money and compares with the week before', () => {
    const entries = [
      entry('2026-12-07', { mood: 4, title: 'Good start', body: 'one two three' }),
      entry('2026-12-08', { mood: 2, body: 'four five' }),
      entry('2026-12-08', { mood: 4 }),
      entry('2026-12-11', { mood: 5, favorite: true, title: 'Best day' }),
      entry('2026-12-05', { mood: 2 }), // week before (Saturday)
      entry('2026-12-06', { mood: 2 }), // week before (Sunday)
      entry('2026-12-14', { mood: 1 }), // after
    ];
    const expenses = [
      spend('2026-12-07', 1000, 'food'),
      spend('2026-12-09', 3000, 'rent'),
      spend('2026-12-10', 500, 'fun', 'impulse'),
      spend('2026-12-11', 700, 'fun', 'impulse'),
      spend('2026-12-09', 9999, 'pay', null, { type: 'income' }),
      spend('2026-12-08', 8888, 'food', null, { deletedAt: 3 }),
      spend('2026-12-01', 4000, 'food'), // week before
    ];
    const notes = [note(new Date(2026, 11, 9, 15).getTime()), note(new Date(2026, 11, 1, 15).getTime())];
    const r = weekReview(entries, expenses, notes, MON, today);

    expect(r).toMatchObject({
      start: MON,
      end: '2026-12-13',
      isCurrent: true,
      entries: 4,
      words: 9, // "Good start" + "one two three" + "four five" + "Best day"
      daysWritten: 3,
      spent: 5200,
      prevSpent: 4000,
      income: 9999,
      impulse: 1200,
      impulseCount: 2,
      notesCreated: 1,
      hasData: true,
    });
    expect(r.moodAvg).toBeCloseTo(3.75);
    expect(r.prevMoodAvg).toBe(2);
    expect(r.spentChangePct).toBeCloseTo(30);
    expect(r.topCategories).toEqual([
      { categoryId: 'rent', amount: 3000 },
      { categoryId: 'fun', amount: 1200 },
      { categoryId: 'food', amount: 1000 },
    ]);
    expect(r.biggest?.amount).toBe(3000);
    expect(r.moodByDay.map((d) => d.mood)).toEqual([4, 3, null, null, 5, null, null]);
    expect(r.highlights.map((e) => e.title)).toEqual(['Best day', '', 'Good start']);
    // streak: the 11th only (nothing on the 12th yet, and a gap on the 10th)
    expect(r.streak).toBe(1);
  });

  it('a week with nothing in it has no data and no change percentage', () => {
    const r = weekReview([], [], [], '2026-11-30', today);
    expect(r.hasData).toBe(false);
    expect(r.isCurrent).toBe(false);
    expect(r.spentChangePct).toBeNull();
    expect(r.moodAvg).toBeNull();
    expect(r.biggest).toBeNull();
  });

  it('measures a past week’s streak at the end of that week', () => {
    const entries = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'].map((d) => entry(d));
    const r = weekReview(entries, [], [], '2026-11-23', today);
    expect(r.streak).toBe(2); // 28th and 29th, as of Sunday the 29th
  });

  it('finds entries from this week in earlier years', () => {
    const old = entry('2024-12-09', { title: 'Two years ago' });
    const r = weekReview([old, entry('2025-12-20')], [], [], MON, today);
    expect(r.onThisWeek.map((e) => e.title)).toEqual(['Two years ago']);
    expect(r.hasData).toBe(false);
  });
});

describe('weekText', () => {
  it('joins the week’s entries, oldest first, skipping empty ones', () => {
    const entries = [
      entry('2026-12-09', { title: 'Wednesday', body: 'Rain.' }),
      entry('2026-12-07', { body: 'Monday body' }),
      entry('2026-12-08'),
      entry('2026-12-20', { body: 'later' }),
    ];
    expect(weekText(entries, MON)).toBe('Monday body\n\nWednesday. Rain.');
  });
});
