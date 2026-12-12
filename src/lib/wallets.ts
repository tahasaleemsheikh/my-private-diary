import { addMonths, daysInMonth, monthOf, parseDate } from './dates';
import { parseAmount } from './money';
import type { Expense, Goal, Recurring, Transfer, Wallet } from './types';

// ---------------------------------------------------------------------------
// Wallets

/** Balance of one wallet: opening balance + income − expenses ± transfers. */
export function walletBalance(wallet: Wallet, expenses: Expense[], transfers: Transfer[]): number {
  return allBalances([wallet], expenses, transfers).get(wallet.id) ?? wallet.openingBalance;
}

/** Balances of all wallets in one pass. */
export function allBalances(wallets: Wallet[], expenses: Expense[], transfers: Transfer[]): Map<string, number> {
  const out = new Map(wallets.map((w) => [w.id, w.openingBalance]));
  for (const x of expenses) {
    if (!x.walletId || x.deletedAt) continue;
    const cur = out.get(x.walletId);
    if (cur === undefined) continue;
    out.set(x.walletId, cur + (x.type === 'income' ? x.amount : -x.amount));
  }
  for (const t of transfers) {
    if (t.deletedAt) continue;
    const from = out.get(t.fromWalletId);
    if (from !== undefined) out.set(t.fromWalletId, from - t.amount);
    const to = out.get(t.toWalletId);
    if (to !== undefined) out.set(t.toWalletId, to + t.amount);
  }
  return out;
}

/** Total of all wallets that are not archived. */
export function netWorth(wallets: Wallet[], expenses: Expense[], transfers: Transfer[]): number {
  const live = wallets.filter((w) => !w.archived && !w.deletedAt);
  const balances = allBalances(live, expenses, transfers);
  let sum = 0;
  for (const w of live) sum += balances.get(w.id) ?? 0;
  return sum;
}

/** The wallet used by the most recently added expense, if any. */
export function lastUsedWalletId(expenses: Expense[], wallets: Wallet[]): string | null {
  const usable = new Set(wallets.filter((w) => !w.archived && !w.deletedAt).map((w) => w.id));
  let best: Expense | null = null;
  for (const x of expenses) {
    if (!x.walletId || x.deletedAt || !usable.has(x.walletId)) continue;
    if (!best || x.createdAt > best.createdAt) best = x;
  }
  return best?.walletId ?? null;
}

export type WalletActivity =
  | { kind: 'expense'; id: string; date: string; delta: number; item: Expense }
  | { kind: 'transfer'; id: string; date: string; delta: number; item: Transfer };

/** Everything that moved money in or out of a wallet, newest first. */
export function walletActivity(walletId: string, expenses: Expense[], transfers: Transfer[]): WalletActivity[] {
  const out: WalletActivity[] = [];
  for (const x of expenses) {
    if (x.walletId !== walletId || x.deletedAt) continue;
    out.push({ kind: 'expense', id: x.id, date: x.date, delta: x.type === 'income' ? x.amount : -x.amount, item: x });
  }
  for (const t of transfers) {
    if (t.deletedAt) continue;
    if (t.fromWalletId === walletId) out.push({ kind: 'transfer', id: t.id, date: t.date, delta: -t.amount, item: t });
    else if (t.toWalletId === walletId) out.push({ kind: 'transfer', id: t.id, date: t.date, delta: t.amount, item: t });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.item.createdAt - a.item.createdAt);
}

/**
 * Parses a balance the user typed; allows 0 and negative numbers (e.g. a credit card that is owed).
 * Empty input means 0. Returns null when the text is not a number.
 */
export function parseSignedAmount(input: string, currency: string): number | null {
  const t = input.trim();
  if (t === '' || /^[-−]?\s*0*(\.0*)?$/.test(t)) return 0;
  const negative = /^[-−]/.test(t);
  const v = parseAmount(t.replace(/^[-−]\s*/, ''), currency);
  if (v === null) return null;
  return negative ? -v : v;
}

// ---------------------------------------------------------------------------
// Savings goals

export function goalSaved(goal: Goal): number {
  return goal.contributions.reduce((s, c) => s + c.amount, 0);
}

/** Fraction of the target saved (can be above 1). */
export function goalProgress(goal: Goal): number {
  return goal.target > 0 ? Math.max(0, goalSaved(goal)) / goal.target : 0;
}

export function goalReached(goal: Goal): boolean {
  return goal.target > 0 && goalSaved(goal) >= goal.target;
}

export const DAY_MS = 86_400_000;

/** Whole days from a to b (YYYY-MM-DD), negative if b is before a. */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / DAY_MS);
}

export interface MonthlyNeed {
  /** Amount to save each month (minor units, rounded up). */
  perMonth: number;
  /** Months left until the deadline (at least 1 when not overdue). */
  months: number;
  overdue: boolean;
}

/** How much to save each month to reach the goal by its deadline. Null without a deadline or once reached. */
export function monthlyNeeded(goal: Goal, today: string): MonthlyNeed | null {
  if (!goal.deadline || goalReached(goal)) return null;
  const remaining = goal.target - Math.max(0, goalSaved(goal));
  const days = daysBetween(today, goal.deadline);
  if (days < 0) return { perMonth: remaining, months: 0, overdue: true };
  const months = Math.max(1, Math.ceil(days / (365.25 / 12)));
  return { perMonth: Math.ceil(remaining / months), months, overdue: false };
}

/** The goal to show first: the unreached goal closest to its target, else the most recent. */
export function topGoal(goals: Goal[]): Goal | null {
  const live = goals.filter((g) => !g.archived && !g.deletedAt);
  if (!live.length) return null;
  const open = live.filter((g) => !goalReached(g));
  const pool = open.length ? open : live;
  return [...pool].sort((a, b) => goalProgress(b) - goalProgress(a) || b.updatedAt - a.updatedAt)[0];
}

// ---------------------------------------------------------------------------
// Bills

/** The date in `month` for a day of month, clamped to the month's last day. */
export function dayInMonth(month: string, day: number): string {
  return `${month}-${String(Math.min(Math.max(1, day), daysInMonth(month))).padStart(2, '0')}`;
}

/** The next date this rule will add a transaction. */
export function nextDueDate(rule: Recurring): string {
  const month = rule.lastMonth ? addMonths(rule.lastMonth, 1) : rule.startMonth;
  return dayInMonth(month, rule.day);
}

export interface UpcomingBill {
  rule: Recurring;
  date: string;
  /** 0 = today */
  daysLeft: number;
}

/**
 * Monthly bills (expense repeats) due within the next `days` days that have not been added yet.
 * `days` of 0 or less turns the list off.
 */
export function upcomingBills(recurring: Recurring[], expenses: Expense[], today: string, days: number): UpcomingBill[] {
  if (days <= 0) return [];
  const out: UpcomingBill[] = [];
  for (const rule of recurring) {
    if (!rule.active || rule.deletedAt || rule.type !== 'expense') continue;
    let date = nextDueDate(rule);
    // Already added for that month (e.g. created by hand or on another device)? Look at the next one.
    const added = (d: string) =>
      expenses.some((x) => x.recurringId === rule.id && !x.deletedAt && monthOf(x.date) === monthOf(d));
    if (added(date)) date = dayInMonth(addMonths(monthOf(date), 1), rule.day);
    const left = daysBetween(today, date);
    if (left < 0 || left > days) continue;
    out.push({ rule, date, daysLeft: left });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.rule.amount - a.rule.amount);
}

/** "Today", "Tomorrow", "In 3 days" */
export function dueLabel(daysLeft: number): string {
  if (daysLeft <= 0) return 'Today';
  if (daysLeft === 1) return 'Tomorrow';
  return `In ${daysLeft} days`;
}
