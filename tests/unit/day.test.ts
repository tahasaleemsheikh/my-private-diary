import { describe, expect, it } from 'vitest';
import { DAY_REASONS, dayData, dayNav, isValidDate, normalizeDay } from '../../src/lib/day';
import type { Entry, Expense, Note, Transfer } from '../../src/lib/types';

const TODAY = '2026-12-12';
const ts = (date: string, h = 12) => new Date(`${date}T${String(h).padStart(2, '0')}:00:00`).getTime();

const entry = (id: string, date: string, time: string, extra: Partial<Entry> = {}): Entry => ({
  id,
  kind: 'entry',
  createdAt: ts(date),
  updatedAt: ts(date),
  journalId: 'j',
  date,
  time,
  title: id,
  body: '',
  mood: null,
  tags: [],
  photos: [],
  favorite: false,
  ...extra,
});

const expense = (id: string, date: string, amount: number, type: Expense['type'] = 'expense', extra: Partial<Expense> = {}): Expense => ({
  id,
  kind: 'expense',
  createdAt: ts(date) + amount,
  updatedAt: ts(date),
  type,
  amount,
  categoryId: 'food',
  date,
  note: '',
  method: null,
  ...extra,
});

const note = (id: string, created: number, updated: number, extra: Partial<Note> = {}): Note => ({
  id,
  kind: 'note',
  createdAt: created,
  updatedAt: updated,
  title: id,
  body: '',
  pinned: false,
  color: 'default',
  checklist: null,
  ...extra,
});

const transfer = (id: string, date: string): Transfer => ({
  id,
  kind: 'transfer',
  createdAt: ts(date),
  updatedAt: ts(date),
  fromWalletId: 'a',
  toWalletId: 'b',
  amount: 500,
  date,
  note: '',
});

describe('choosing the day', () => {
  it('accepts only real YYYY-MM-DD dates', () => {
    expect(isValidDate('2026-12-01')).toBe(true);
    expect(isValidDate('2024-02-29')).toBe(true);
    for (const bad of ['2026-02-30', '2026-13-01', '26-12-01', '2026-12-1', '', null, undefined, 'today']) {
      expect(isValidDate(bad)).toBe(false);
    }
  });

  it('falls back to today for a missing or broken date', () => {
    expect(normalizeDay(null, TODAY)).toBe(TODAY);
    expect(normalizeDay('nope', TODAY)).toBe(TODAY);
    expect(normalizeDay('2026-11-30', TODAY)).toBe('2026-11-30');
  });

  it('moves a day back and forward, but never past today', () => {
    expect(dayNav('2026-12-01', TODAY)).toEqual({ prev: '2026-11-30', next: '2026-12-02' });
    expect(dayNav('2026-12-31', '2027-01-05')).toEqual({ prev: '2026-12-30', next: '2027-01-01' });
    expect(dayNav(TODAY, TODAY)).toEqual({ prev: '2026-12-11', next: null });
  });
});

describe('what happened on a day', () => {
  const D = '2026-12-10';
  const data = {
    entries: [
      entry('evening', D, '21:00'),
      entry('morning', D, '08:15'),
      entry('other-day', '2026-12-09', '10:00'),
      entry('trashed', D, '12:00', { deletedAt: 1 }),
    ],
    expenses: [
      expense('lunch', D, 800, 'expense', { reason: 'impulse' }),
      expense('salary', D, 50000, 'income'),
      expense('bus', D, 100),
      expense('yesterday', '2026-12-09', 999),
      expense('gone', D, 5, 'expense', { deletedAt: 2 }),
    ],
    notes: [
      note('made-today', ts(D, 9), ts(D, 10)),
      note('edited-today', ts('2026-12-01'), ts(D, 18)),
      note('old', ts('2026-12-01'), ts('2026-12-02')),
    ],
    transfers: [transfer('t1', D), transfer('t2', '2026-12-11')],
  };

  it('collects entries in time order, money and totals, notes and transfers', () => {
    const day = dayData(D, data);
    expect(day.entries.map((e) => e.id)).toEqual(['morning', 'evening']);
    expect(day.money.map((x) => x.id).sort()).toEqual(['bus', 'lunch', 'salary']);
    expect(day.spent).toBe(900);
    expect(day.earned).toBe(50000);
    expect(day.notes).toEqual([
      { note: data.notes[1], how: 'edited' },
      { note: data.notes[0], how: 'created' },
    ]);
    expect(day.transfers.map((t) => t.id)).toEqual(['t1']);
    expect(day.empty).toBe(false);
  });

  it('is empty when nothing happened', () => {
    const day = dayData('2026-12-05', data);
    expect(day).toMatchObject({ entries: [], money: [], notes: [], transfers: [], spent: 0, earned: 0, empty: true });
  });

  it('has a label for every spending reason', () => {
    expect(Object.keys(DAY_REASONS).sort()).toEqual(['impulse', 'need', 'planned', 'want']);
  });
});
