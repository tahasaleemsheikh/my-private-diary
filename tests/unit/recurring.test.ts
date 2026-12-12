import { describe, expect, it } from 'vitest';
import { dueRecurring } from '../../src/lib/recurring';
import type { Recurring } from '../../src/lib/types';

function rule(extra: Partial<Recurring> = {}): Recurring {
  return {
    id: 'r1',
    kind: 'recurring',
    createdAt: 1,
    updatedAt: 1,
    type: 'expense',
    amount: 250000,
    categoryId: 'cat-rent',
    note: 'Rent',
    method: 'bank',
    day: 5,
    startMonth: '2026-09',
    lastMonth: '',
    active: true,
    ...extra,
  };
}

describe('dueRecurring', () => {
  it('catches up on every missed month', () => {
    const { expenses, rules } = dueRecurring([rule()], '2026-12-12', 99);
    expect(expenses.map((x) => x.date)).toEqual(['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05']);
    expect(expenses.map((x) => x.id)).toEqual(['rec-r1-2026-09', 'rec-r1-2026-10', 'rec-r1-2026-11', 'rec-r1-2026-12']);
    expect(expenses[0]).toMatchObject({
      kind: 'expense',
      type: 'expense',
      amount: 250000,
      categoryId: 'cat-rent',
      note: 'Rent',
      method: 'bank',
      recurringId: 'r1',
      createdAt: 99,
      updatedAt: 99,
    });
    expect(rules).toEqual([{ ...rule(), lastMonth: '2026-12', updatedAt: 99 }]);
  });

  it('only creates months after the last generated one', () => {
    const { expenses, rules } = dueRecurring([rule({ lastMonth: '2026-11', day: 1 })], '2026-12-12');
    expect(expenses.map((x) => x.date)).toEqual(['2026-12-01']);
    expect(rules[0].lastMonth).toBe('2026-12');
  });

  it('does nothing when everything is already generated', () => {
    expect(dueRecurring([rule({ lastMonth: '2026-12' })], '2026-12-31')).toEqual({ expenses: [], rules: [] });
  });

  it('waits until the day comes this month', () => {
    const { expenses, rules } = dueRecurring([rule({ day: 20, startMonth: '2026-12' })], '2026-12-12');
    expect(expenses).toEqual([]);
    expect(rules).toEqual([]);
    expect(dueRecurring([rule({ day: 20, startMonth: '2026-12' })], '2026-12-20').expenses).toHaveLength(1);
  });

  it('uses the last day for short months', () => {
    expect(dueRecurring([rule({ day: 31, startMonth: '2026-02' })], '2026-02-28').expenses[0].date).toBe('2026-02-28');
    expect(dueRecurring([rule({ day: 31, startMonth: '2028-02' })], '2028-02-29').expenses[0].date).toBe('2028-02-29');
    expect(dueRecurring([rule({ day: 31, startMonth: '2026-04' })], '2026-04-30').expenses[0].date).toBe('2026-04-30');
  });

  it('skips paused and deleted rules', () => {
    expect(dueRecurring([rule({ active: false })], '2026-12-12').expenses).toEqual([]);
    expect(dueRecurring([rule({ deletedAt: 5 })], '2026-12-12').expenses).toEqual([]);
  });

  it('works for income and across a year change', () => {
    const { expenses } = dueRecurring([rule({ type: 'income', startMonth: '2026-11', day: 1 })], '2027-01-01');
    expect(expenses.map((x) => [x.date, x.type])).toEqual([
      ['2026-11-01', 'income'],
      ['2026-12-01', 'income'],
      ['2027-01-01', 'income'],
    ]);
  });

  it('gives the same ids every time, so a month is never doubled', () => {
    const a = dueRecurring([rule()], '2026-12-12').expenses.map((x) => x.id);
    const b = dueRecurring([rule()], '2026-12-12').expenses.map((x) => x.id);
    expect(a).toEqual(b);
  });

  it('does not start before the start month', () => {
    expect(dueRecurring([rule({ startMonth: '2027-03' })], '2026-12-12').expenses).toEqual([]);
  });
});
