import { describe, expect, it } from 'vitest';
import {
  allBalances,
  daysBetween,
  dueLabel,
  goalProgress,
  goalReached,
  goalSaved,
  lastUsedWalletId,
  monthlyNeeded,
  netWorth,
  nextDueDate,
  parseSignedAmount,
  topGoal,
  upcomingBills,
  walletActivity,
  walletBalance,
} from '../../src/lib/wallets';
import type { Expense, Goal, Recurring, Transfer, Wallet } from '../../src/lib/types';

const wallet = (id: string, opening = 0, archived = false): Wallet => ({
  id,
  kind: 'wallet',
  name: id,
  emoji: '💵',
  openingBalance: opening,
  archived,
  createdAt: 1,
  updatedAt: 1,
});

let n = 0;
const expense = (p: Partial<Expense>): Expense => ({
  id: 'x' + n++,
  kind: 'expense',
  type: 'expense',
  amount: 100,
  categoryId: 'cat-food',
  date: '2026-12-10',
  note: '',
  method: null,
  createdAt: n,
  updatedAt: n,
  ...p,
});

const transfer = (from: string, to: string, amount: number, p: Partial<Transfer> = {}): Transfer => ({
  id: 't' + n++,
  kind: 'transfer',
  fromWalletId: from,
  toWalletId: to,
  amount,
  date: '2026-12-11',
  note: '',
  createdAt: n,
  updatedAt: n,
  ...p,
});

const goal = (p: Partial<Goal>): Goal => ({
  id: 'g' + n++,
  kind: 'goal',
  name: 'Bike',
  emoji: '🚲',
  target: 10_000,
  deadline: null,
  contributions: [],
  archived: false,
  createdAt: n,
  updatedAt: n,
  ...p,
});

const rule = (p: Partial<Recurring>): Recurring => ({
  id: 'r' + n++,
  kind: 'recurring',
  type: 'expense',
  amount: 5000,
  categoryId: 'cat-rent',
  note: 'Rent',
  method: null,
  day: 15,
  startMonth: '2026-12',
  lastMonth: '',
  active: true,
  createdAt: n,
  updatedAt: n,
  ...p,
});

describe('wallet balances', () => {
  const cash = wallet('cash', 1000);
  const bank = wallet('bank', 50_000);
  const expenses = [
    expense({ walletId: 'cash', amount: 300 }),
    expense({ walletId: 'cash', type: 'income', amount: 200 }),
    expense({ walletId: 'bank', amount: 1000 }),
    expense({ walletId: null, amount: 999 }),
    expense({ walletId: 'cash', amount: 50, deletedAt: 5 }),
  ];
  const transfers = [transfer('bank', 'cash', 2000)];

  it('adds income, subtracts expenses and applies transfers', () => {
    expect(walletBalance(cash, expenses, transfers)).toBe(1000 - 300 + 200 + 2000);
    expect(walletBalance(bank, expenses, transfers)).toBe(50_000 - 1000 - 2000);
  });

  it('computes all balances at once and ignores unknown wallets', () => {
    const b = allBalances([cash, bank], [...expenses, expense({ walletId: 'gone', amount: 7 })], transfers);
    expect(b.get('cash')).toBe(2900);
    expect(b.get('bank')).toBe(47_000);
    expect(b.has('gone')).toBe(false);
  });

  it('net worth skips archived wallets; transfers do not change it', () => {
    const old = wallet('old', 123, true);
    expect(netWorth([cash, bank, old], expenses, transfers)).toBe(2900 + 47_000);
    expect(netWorth([cash, bank], expenses, [])).toBe(netWorth([cash, bank], expenses, transfers));
  });

  it('lists a wallet activity newest first', () => {
    const act = walletActivity('cash', expenses, transfers);
    // Newest date first; on the same date the most recently added first.
    expect(act.map((a) => a.delta)).toEqual([2000, 200, -300]);
    expect(act[0].kind).toBe('transfer');
  });

  it('finds the last used wallet', () => {
    expect(lastUsedWalletId(expenses, [cash, bank])).toBe('bank');
    expect(lastUsedWalletId(expenses, [cash, wallet('bank', 0, true)])).toBe('cash');
    expect(lastUsedWalletId([], [cash])).toBeNull();
  });
});

describe('parseSignedAmount', () => {
  it('accepts zero, empty and negative balances', () => {
    expect(parseSignedAmount('', 'USD')).toBe(0);
    expect(parseSignedAmount('0', 'USD')).toBe(0);
    expect(parseSignedAmount('-0.00', 'USD')).toBe(0);
    expect(parseSignedAmount('1,250.50', 'USD')).toBe(125_050);
    expect(parseSignedAmount('-300', 'USD')).toBe(-30_000);
    expect(parseSignedAmount('−5', 'USD')).toBe(-500);
    expect(parseSignedAmount('abc', 'USD')).toBeNull();
  });
});

describe('savings goals', () => {
  it('sums contributions and withdrawals', () => {
    const g = goal({ contributions: [{ id: 'a', date: '2026-01-01', amount: 4000 }, { id: 'b', date: '2026-02-01', amount: -1000 }] });
    expect(goalSaved(g)).toBe(3000);
    expect(goalProgress(g)).toBeCloseTo(0.3);
    expect(goalReached(g)).toBe(false);
    expect(goalReached(goal({ contributions: [{ id: 'a', date: '2026-01-01', amount: 10_000 }] }))).toBe(true);
  });

  it('works out the monthly amount to reach the deadline', () => {
    const g = goal({ target: 12_000, deadline: '2027-12-12', contributions: [] });
    const need = monthlyNeeded(g, '2026-12-12')!;
    expect(need.overdue).toBe(false);
    expect(need.months).toBe(12);
    expect(need.perMonth).toBe(1000);
    expect(monthlyNeeded(goal({ deadline: null }), '2026-12-12')).toBeNull();
  });

  it('flags a passed deadline and needs at least one month', () => {
    const late = monthlyNeeded(goal({ target: 5000, deadline: '2026-11-01' }), '2026-12-12')!;
    expect(late.overdue).toBe(true);
    expect(late.perMonth).toBe(5000);
    const soon = monthlyNeeded(goal({ target: 5000, deadline: '2026-12-20' }), '2026-12-12')!;
    expect(soon.months).toBe(1);
  });

  it('picks the unreached goal closest to done', () => {
    const a = goal({ name: 'A', contributions: [{ id: '1', date: 'x', amount: 2000 }] });
    const b = goal({ name: 'B', contributions: [{ id: '1', date: 'x', amount: 8000 }] });
    const done = goal({ name: 'Done', contributions: [{ id: '1', date: 'x', amount: 10_000 }] });
    const archived = goal({ name: 'Arch', archived: true, contributions: [{ id: '1', date: 'x', amount: 9000 }] });
    expect(topGoal([a, b, done, archived])?.name).toBe('B');
    expect(topGoal([done])?.name).toBe('Done');
    expect(topGoal([])).toBeNull();
  });
});

describe('upcoming bills', () => {
  const today = '2026-12-12';

  it('finds the next due date', () => {
    expect(nextDueDate(rule({ lastMonth: '2026-11', day: 31 }))).toBe('2026-12-31');
    expect(nextDueDate(rule({ lastMonth: '2027-01', day: 31 }))).toBe('2027-02-28');
    expect(nextDueDate(rule({ startMonth: '2027-03', lastMonth: '', day: 5 }))).toBe('2027-03-05');
  });

  it('lists bills due within the window, soonest first', () => {
    const rent = rule({ note: 'Rent', lastMonth: '2026-11', day: 15 });
    const net = rule({ note: 'Internet', lastMonth: '2026-11', day: 13 });
    const far = rule({ note: 'Far', lastMonth: '2026-11', day: 28 });
    const income = rule({ type: 'income', lastMonth: '2026-11', day: 14 });
    const paused = rule({ active: false, lastMonth: '2026-11', day: 14 });
    const bills = upcomingBills([rent, net, far, income, paused], [], today, 7);
    expect(bills.map((b) => b.rule.note)).toEqual(['Internet', 'Rent']);
    expect(bills.map((b) => b.daysLeft)).toEqual([1, 3]);
  });

  it('skips a month that was already added and can be turned off', () => {
    const rent = rule({ lastMonth: '2026-11', day: 14 });
    const paid = expense({ recurringId: rent.id, date: '2026-12-01' });
    expect(upcomingBills([rent], [paid], today, 7)).toEqual([]);
    expect(upcomingBills([rent], [], today, 0)).toEqual([]);
  });

  it('labels the days left', () => {
    expect(dueLabel(0)).toBe('Today');
    expect(dueLabel(1)).toBe('Tomorrow');
    expect(dueLabel(5)).toBe('In 5 days');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });
});
