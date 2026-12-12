import { CalendarClock } from 'lucide-react';
import { formatDayMonth } from '../../lib/dates';
import { UNKNOWN_CATEGORY } from '../../lib/defaults';
import type { Category } from '../../lib/types';
import { dueLabel, type UpcomingBill } from '../../lib/wallets';

/** Bills (monthly repeats) coming up in the next few days. */
export function BillsDueList({
  bills,
  categories,
  format,
}: {
  bills: UpcomingBill[];
  categories: Category[];
  format: (minor: number) => string;
}) {
  const cats = new Map(categories.map((c) => [c.id, c]));
  return (
    <ul className="bills-list">
      {bills.map(({ rule, date, daysLeft }) => {
        const cat = cats.get(rule.categoryId) ?? UNKNOWN_CATEGORY;
        return (
          <li key={rule.id} className="bill-row">
            <span className="list-icon" aria-hidden="true">
              {cat.emoji}
            </span>
            <span className="grow">
              <span className="block truncate tx-title">{rule.note || cat.name}</span>
              <span className={'block small' + (daysLeft <= 1 ? ' bill-soon' : ' muted')}>
                {daysLeft <= 1 && <CalendarClock size={13} aria-hidden="true" />} {dueLabel(daysLeft)} · {formatDayMonth(date)}
              </span>
            </span>
            <span className="tx-amt num">{format(rule.amount)}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function billsTotal(bills: UpcomingBill[]): number {
  return bills.reduce((s, b) => s + b.rule.amount, 0);
}
