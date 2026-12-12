import { useMemo, useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Download, FileUp, Landmark, PiggyBank, Repeat, Wallet } from 'lucide-react';
import { BudgetMeter, ColumnChart, RankedBars, StatTile } from '../components/charts';
import { BillsDueList, billsTotal } from '../components/money/BillsDue';
import { GoalMeter } from '../components/money/GoalMeter';
import { Chip, EmptyState, Fab, TopBar, useMoney, useToast } from '../components/ui';
import { allBalances, netWorth, topGoal, upcomingBills } from '../lib/wallets';
import { addMonths, formatMonth, formatMonthShort, friendlyDate, monthOf, todayStr } from '../lib/dates';
import { PAY_METHODS, UNKNOWN_CATEGORY } from '../lib/defaults';
import { expensesToCsv, shareOrDownload } from '../lib/files';
import { REASONS, reasonOf } from '../lib/reasons';
import { navigate } from '../lib/router';
import { averagePerDay, monthSummary, monthlyTotals } from '../lib/stats';
import { useDiary } from '../lib/store';
import type { Category, Expense, SpendReason } from '../lib/types';
import '../styles/money.css';
import '../styles/wallets.css';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Filter value for transactions without a wallet. */
const NO_WALLET = '__none__';

export default function Money({ query }: { query: URLSearchParams }) {
  const { expenses, settings, wallets, transfers, goals, recurring } = useDiary();
  const money = useMoney();
  const toast = useToast();
  const today = todayStr();
  const thisMonth = monthOf(today);
  const qMonth = query.get('month') ?? '';
  const month = MONTH_RE.test(qMonth) ? qMonth : thisMonth;
  const [catFilter, setCatFilter] = useState<string | null>(null);
  const [walletFilter, setWalletFilter] = useState<string | null>(null);
  const [reasonFilter, setReasonFilter] = useState<SpendReason | null>(null);

  const setMonth = (m: string) => {
    setCatFilter(null);
    setReasonFilter(null);
    navigate(m === thisMonth ? '/money' : `/money?month=${m}`, { replace: true });
  };

  const signed = (v: number) => (v < 0 ? '−' + money(-v) : money(v));
  const liveWallets = useMemo(() => wallets.filter((w) => !w.archived), [wallets]);
  const balances = useMemo(() => allBalances(wallets, expenses, transfers), [wallets, expenses, transfers]);
  const worth = useMemo(() => netWorth(wallets, expenses, transfers), [wallets, expenses, transfers]);
  const goal = useMemo(() => topGoal(goals), [goals]);
  const liveGoals = goals.filter((g) => !g.archived).length;
  const billsDays = settings.billsAheadDays ?? 7;
  const bills = useMemo(
    () => (month === thisMonth ? upcomingBills(recurring, expenses, today, billsDays) : []),
    [month, thisMonth, recurring, expenses, today, billsDays],
  );

  const cats = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);
  const catOf = (id: string): Category => cats.get(id) ?? UNKNOWN_CATEGORY;

  const summary = useMemo(() => monthSummary(expenses, month), [expenses, month]);
  const trend = useMemo(() => monthlyTotals(expenses, month, 6), [expenses, month]);
  const monthItems = useMemo(() => expenses.filter((x) => monthOf(x.date) === month), [expenses, month]);
  const walletNames = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);
  // Wallets used this month (plus every active one) are offered as filters.
  const filterWallets = useMemo(() => {
    const used = new Set(monthItems.map((x) => x.walletId).filter(Boolean) as string[]);
    return wallets.filter((w) => !w.archived || used.has(w.id));
  }, [wallets, monthItems]);
  const usedReasons = REASONS.filter((r) => monthItems.some((x) => x.type === 'expense' && x.reason === r.value));
  const hasUnassigned = monthItems.some((x) => !x.walletId || !walletNames.has(x.walletId));
  const listItems = monthItems.filter((x) => {
    if (catFilter && (x.categoryId !== catFilter || x.type !== 'expense')) return false;
    if (reasonFilter && (x.type !== 'expense' || x.reason !== reasonFilter)) return false;
    if (walletFilter === NO_WALLET) return !x.walletId || !walletNames.has(x.walletId);
    if (walletFilter) return x.walletId === walletFilter;
    return true;
  });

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
            <button className="icon-btn" aria-label="Import bank statement" title="Import bank statement" onClick={() => navigate('/import')}>
              <FileUp size={21} />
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

        {bills.length > 0 && (
          <section className="card" aria-labelledby="bills-title">
            <div className="card-head">
              <h2 id="bills-title" className="row" style={{ gap: 8 }}>
                <CalendarClock size={18} aria-hidden="true" /> Bills due soon
              </h2>
              <span className="small muted num">{money(billsTotal(bills))}</span>
            </div>
            <BillsDueList bills={bills} categories={settings.categories} format={(v) => money(v)} />
            <a className="card-link small" href="#/recurring">
              Recurring payments
            </a>
          </section>
        )}

        <div className="money-extras">
          <section className="card" aria-labelledby="wallets-card-title">
            <div className="card-head">
              <h2 id="wallets-card-title">Wallets</h2>
              <a className="card-link" href="#/wallets">
                {liveWallets.length ? 'Manage' : 'Set up'}
              </a>
            </div>
            {liveWallets.length ? (
              <>
                <div className="small muted">Net worth</div>
                <div className={'networth-line num' + (worth < 0 ? ' danger-text' : '')}>{signed(worth)}</div>
                <div className="wallet-strip">
                  {liveWallets.map((w) => {
                    const b = balances.get(w.id) ?? 0;
                    return (
                      <a key={w.id} className="wallet-tile" href={'#/wallets/' + w.id}>
                        <span className="wallet-tile-name">
                          <span aria-hidden="true">{w.emoji}</span> {w.name}
                        </span>
                        <span className={'wallet-tile-bal num' + (b < 0 ? ' danger-text' : '')}>{signed(b)}</span>
                      </a>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="small muted extras-empty">
                <Landmark size={16} aria-hidden="true" /> Track cash, bank and JazzCash/Easypaisa balances, and move money between them.
              </p>
            )}
          </section>

          <section className="card" aria-labelledby="goals-card-title">
            <div className="card-head">
              <h2 id="goals-card-title">Savings goals</h2>
              <a className="card-link" href="#/goals">
                {liveGoals ? (liveGoals > 1 ? `All ${liveGoals}` : 'Open') : 'Start one'}
              </a>
            </div>
            {goal ? (
              <a className="goal-mini" href="#/goals">
                <span className="goal-mini-name">
                  <span aria-hidden="true">{goal.emoji}</span> {goal.name}
                </span>
                <GoalMeter goal={goal} format={(v) => money(v)} compact />
              </a>
            ) : (
              <p className="small muted extras-empty">
                <PiggyBank size={16} aria-hidden="true" /> Saving for something? Set a target and watch it grow.
              </p>
            )}
          </section>
        </div>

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
            {filterWallets.length > 0 && (
              <div className="row-wrap wallet-filter" role="group" aria-label="Filter by wallet">
                <Chip active={!walletFilter} onClick={() => setWalletFilter(null)}>
                  All wallets
                </Chip>
                {filterWallets.map((w) => (
                  <Chip key={w.id} active={walletFilter === w.id} onClick={() => setWalletFilter(walletFilter === w.id ? null : w.id)}>
                    {w.emoji} {w.name}
                  </Chip>
                ))}
                {hasUnassigned && (
                  <Chip active={walletFilter === NO_WALLET} onClick={() => setWalletFilter(walletFilter === NO_WALLET ? null : NO_WALLET)}>
                    No wallet
                  </Chip>
                )}
              </div>
            )}
            {usedReasons.length > 0 && (
              <div className="row-wrap reason-filter" role="group" aria-label="Filter by reason">
                <span className="small muted">Why:</span>
                {usedReasons.map((r) => (
                  <Chip key={r.value} active={reasonFilter === r.value} onClick={() => setReasonFilter(reasonFilter === r.value ? null : r.value)}>
                    <span aria-hidden="true">{r.emoji}</span> {r.label}
                  </Chip>
                ))}
              </div>
            )}
            {groups.length === 0 && <p className="small muted center">Nothing matches this filter.</p>}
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
                      const w = x.walletId ? walletNames.get(x.walletId) : undefined;
                      const why = x.type === 'expense' ? reasonOf(x.reason) : undefined;
                      const sub = [
                        x.note ? cat.name : null,
                        w ? w.name : methodLabel(x.method),
                        x.recurringId ? 'Monthly' : null,
                        x.photos?.length ? '🧾' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <button key={x.id} className="list-row" onClick={() => navigate(`/expense/${x.id}`)}>
                          <span className="list-icon" aria-hidden="true">
                            {cat.emoji}
                          </span>
                          <span className="grow">
                            <span className="block truncate tx-title">
                              {x.note || cat.name}
                              {why && (
                                <span className="tx-reason" role="img" aria-label={'Why: ' + why.label} title={why.label}>
                                  {why.emoji}
                                </span>
                              )}
                            </span>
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
