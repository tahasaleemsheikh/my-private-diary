import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Repeat, Wallet } from 'lucide-react';
import { BudgetMeter, ColumnChart, RankedBars, StatTile } from '../components/charts';
import { Chip, EmptyState, Fab, TopBar, useMoney, useToast } from '../components/ui';
import { addMonths, formatMonth, formatMonthShort, friendlyDate, monthOf, todayStr } from '../lib/dates';
import { PAY_METHODS, UNKNOWN_CATEGORY } from '../lib/defaults';
import { expensesToCsv, shareOrDownload } from '../lib/files';
import { navigate } from '../lib/router';
import { averagePerDay, monthSummary, monthlyTotals } from '../lib/stats';
import { useDiary } from '../lib/store';
import type { Category, Expense } from '../lib/types';
import '../styles/money.css';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export default function Money({ query }: { query: URLSearchParams }) {
  const { expenses, settings } = useDiary();
  const money = useMoney();
  const toast = useToast();
  const today = todayStr();
  const thisMonth = monthOf(today);
  const qMonth = query.get('month') ?? '';
  const month = MONTH_RE.test(qMonth) ? qMonth : thisMonth;
  const [catFilter, setCatFilter] = useState<string | null>(null);

  const setMonth = (m: string) => {
    setCatFilter(null);
    navigate(m === thisMonth ? '/money' : `/money?month=${m}`, { replace: true });
  };

  const cats = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);
  const catOf = (id: string): Category => cats.get(id) ?? UNKNOWN_CATEGORY;

  const summary = useMemo(() => monthSummary(expenses, month), [expenses, month]);
  const trend = useMemo(() => monthlyTotals(expenses, month, 6), [expenses, month]);
  const monthItems = useMemo(() => expenses.filter((x) => monthOf(x.date) === month), [expenses, month]);
  const listItems = catFilter ? monthItems.filter((x) => x.categoryId === catFilter && x.type === 'expense') : monthItems;

  const groups = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const x of listItems) {
      const g = map.get(x.date);
      if (g) g.push(x);
      else map.set(x.date, [x]);
    }
    return [...map.entries()];
  }, [listItems]);

  const balance = summary.income - summary.spent;
  const perDay = averagePerDay(summary.spent, month, today);
  const categoryBudgets = Object.entries(settings.categoryBudgets ?? {}).filter(([, b]) => b > 0);

  const exportCsv = async () => {
    if (!expenses.length) {
      toast('Nothing to export yet');
      return;
    }
    const csv = expensesToCsv(expenses, settings.categories, settings.currency);
    const res = await shareOrDownload(`expenses-${today}.csv`, new Blob(['﻿' + csv], { type: 'text/csv' }));
    if (res !== 'cancelled') toast(`Exported ${expenses.length} transaction${expenses.length === 1 ? '' : 's'}`);
  };

  const methodLabel = (m: Expense['method']) => PAY_METHODS.find((p) => p.value === m)?.label;
  const newDate = month === thisMonth ? today : `${month}-01`;

  return (
    <div className="screen">
      <TopBar
        title="Money"
        actions={
          <>
            <button className="icon-btn" aria-label="Recurring payments" title="Recurring payments" onClick={() => navigate('/recurring')}>
              <Repeat size={21} />
            </button>
            <button className="icon-btn" aria-label="Export CSV" title="Export CSV" onClick={() => void exportCsv()}>
              <Download size={21} />
            </button>
          </>
        }
      />
      <div className="content stack-lg">
        <div className="month-switch">
          <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
            <ChevronLeft size={22} />
          </button>
          <div className="month-label">
            <span aria-live="polite">{formatMonth(month)}</span>
            {month !== thisMonth && (
              <button className="card-link" onClick={() => setMonth(thisMonth)}>
                This month
              </button>
            )}
          </div>
          <button className="icon-btn" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>
            <ChevronRight size={22} />
          </button>
        </div>

        <section className="card money-summary" aria-label="Summary">
          <span className="stat-label">Spent in {formatMonthShort(month)}</span>
          <span className="money-hero">{money(summary.spent)}</span>
          <div className="money-kpis">
            <StatTile label="Income" value={<span className={summary.income > 0 ? 'good' : ''}>{money(summary.income)}</span>} />
            <StatTile
              label="Balance"
              value={<span className={balance > 0 ? 'good' : balance < 0 ? 'danger-text' : ''}>{balance < 0 ? '−' + money(-balance) : money(balance)}</span>}
            />
            <StatTile label="Per day" value={money(perDay)} />
          </div>
          {settings.monthlyBudget ? (
            <BudgetMeter label="Monthly budget" spent={summary.spent} budget={settings.monthlyBudget} format={(v) => money(v)} />
          ) : (
            <a className="card-link budget-link" href="#/settings">
              Set a monthly budget
            </a>
          )}
        </section>

        {summary.count === 0 ? (
          <EmptyState
            icon={<Wallet size={30} />}
            title={`No transactions in ${formatMonth(month)}`}
            text="Tap + to add an expense or income. It only takes three taps."
          />
        ) : (
          <>
            {summary.byCategory.length > 0 && (
              <section className="card" aria-labelledby="where-title">
                <div className="card-head">
                  <h2 id="where-title">Where your money went</h2>
                </div>
                <RankedBars
                  label="Spending by category"
                  items={summary.byCategory.map((c) => {
                    const cat = catOf(c.categoryId);
                    return { key: c.categoryId, label: cat.name, emoji: cat.emoji, value: c.amount };
                  })}
                  total={summary.spent}
                  format={(v) => money(v)}
                  onSelect={(k) => setCatFilter((cur) => (cur === k ? null : k))}
                  selectedKey={catFilter}
                  limit={6}
                />
              </section>
            )}

            {categoryBudgets.length > 0 && (
              <section className="card stack" aria-labelledby="cat-budgets-title">
                <div className="card-head">
                  <h2 id="cat-budgets-title">Category budgets</h2>
                </div>
                {categoryBudgets.map(([id, budget]) => {
                  const cat = catOf(id);
                  const spent = summary.byCategory.find((c) => c.categoryId === id)?.amount ?? 0;
                  return (
                    <BudgetMeter
                      key={id}
                      label={
                        <>
                          <span aria-hidden="true">{cat.emoji}</span> {cat.name}
                        </>
                      }
                      spent={spent}
                      budget={budget}
                      format={(v) => money(v)}
                    />
                  );
                })}
              </section>
            )}
          </>
        )}

        {trend.some((t) => t.spent > 0) && (
          <section className="card" aria-labelledby="trend-title">
            <div className="card-head">
              <h2 id="trend-title">Last 6 months</h2>
            </div>
            <ColumnChart
              title="Spending in the last 6 months"
              data={trend.map((t) => ({ key: t.month, label: formatMonthShort(t.month), fullLabel: formatMonth(t.month), value: t.spent }))}
              highlightKey={month}
              format={(v) => money(v)}
              formatAxis={(v) => money(v, { compact: true })}
            />
          </section>
        )}

        {summary.count > 0 && (
          <section aria-labelledby="tx-title" className="stack">
            <div className="row between">
              <h2 id="tx-title" className="section-title" style={{ margin: '0 4px' }}>
                Transactions
              </h2>
              {catFilter && (
                <Chip active onRemove={() => setCatFilter(null)}>
                  {catOf(catFilter).emoji} {catOf(catFilter).name}
                </Chip>
              )}
            </div>
            {groups.map(([date, items]) => {
              const daySpent = items.reduce((s, x) => s + (x.type === 'expense' ? x.amount : 0), 0);
              return (
                <div key={date} className="tx-day">
                  <div className="tx-day-head">
                    <span>{friendlyDate(date, today)}</span>
                    {daySpent > 0 && <span className="num">−{money(daySpent)}</span>}
                  </div>
                  <div className="list">
                    {items.map((x) => {
                      const cat = catOf(x.categoryId);
                      const sub = [x.note ? cat.name : null, methodLabel(x.method), x.recurringId ? 'Monthly' : null].filter(Boolean).join(' · ');
                      return (
                        <button key={x.id} className="list-row" onClick={() => navigate(`/expense/${x.id}`)}>
                          <span className="list-icon" aria-hidden="true">
                            {cat.emoji}
                          </span>
                          <span className="grow">
                            <span className="block truncate tx-title">{x.note || cat.name}</span>
                            {sub && <span className="block small muted truncate">{sub}</span>}
                          </span>
                          <span className={'tx-amt num' + (x.type === 'income' ? ' good' : '')}>
                            {x.type === 'income' ? '+' : '−'}
                            {money(x.amount)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>
      <Fab label="Add expense" onClick={() => navigate(`/expense/new?date=${newDate}`)} />
    </div>
  );
}
