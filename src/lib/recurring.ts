import { addMonths, daysInMonth, monthOf } from './dates';
import type { Expense, Recurring } from './types';

/**
 * Creates the expenses that recurring rules owe up to today.
 * Generated ids are deterministic (rule + month), so the same month is never created twice.
 */
export function dueRecurring(
  rules: Recurring[],
  today: string,
  now = Date.now(),
): { expenses: Expense[]; rules: Recurring[] } {
  const expenses: Expense[] = [];
  const updated: Recurring[] = [];
  const current = monthOf(today);
  for (const rule of rules) {
    if (!rule.active || rule.deletedAt) continue;
    let month = rule.lastMonth ? addMonths(rule.lastMonth, 1) : rule.startMonth;
    let last = rule.lastMonth;
    let guard = 0;
    while (month <= current && guard++ < 240) {
      const day = Math.min(Math.max(1, rule.day), daysInMonth(month));
      const date = `${month}-${String(day).padStart(2, '0')}`;
      if (date > today) break;
      expenses.push({
        id: `rec-${rule.id}-${month}`,
        kind: 'expense',
        type: rule.type,
        amount: rule.amount,
        categoryId: rule.categoryId,
        note: rule.note,
        method: rule.method,
        date,
        recurringId: rule.id,
        walletId: rule.walletId ?? null,
        createdAt: now,
        updatedAt: now,
      });
      last = month;
      month = addMonths(month, 1);
    }
    if (last !== rule.lastMonth) updated.push({ ...rule, lastMonth: last, updatedAt: now });
  }
  return { expenses, rules: updated };
}
