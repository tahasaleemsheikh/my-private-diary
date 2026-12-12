import { useMemo } from 'react';
import { ArrowLeftRight, CalendarDays, ChevronLeft, ChevronRight, PenLine, StickyNote, Wallet } from 'lucide-react';
import { EntryCard } from '../components/diary/EntryCard';
import { EmptyState, TopBar, useMoney } from '../components/ui';
import { formatLong, friendlyDate, todayStr, weekdayLong } from '../lib/dates';
import { dayData, dayNav, normalizeDay } from '../lib/day';
import { UNKNOWN_CATEGORY } from '../lib/defaults';
import { reasonOf } from '../lib/reasons';
import { navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import type { Category, Note } from '../lib/types';
import '../styles/diary.css';
import '../styles/money.css';
import '../styles/day.css';

/** One day at a glance: what you wrote, what you spent and the notes you touched. */
export default function DayView({ date: asked }: { date: string | null }) {
  const { entries, expenses, notes, transfers, wallets, journals, settings } = useDiary();
  const money = useMoney();
  const today = todayStr();
  const date = normalizeDay(asked, today);
  const day = useMemo(
    () => dayData(date, { entries, expenses, notes, transfers }),
    [date, entries, expenses, notes, transfers],
  );
  const { prev, next } = dayNav(date, today);

  const cats = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);
  const catOf = (id: string): Category => cats.get(id) ?? UNKNOWN_CATEGORY;
  const walletName = (id: string) => wallets.find((w) => w.id === id)?.name ?? 'Wallet';
  const journalName = (id: string) => (journals.length > 1 ? journals.find((j) => j.id === id)?.name : undefined);
  const go = (d: string) => navigate('/day/' + d, { replace: true });
  const write = () => navigate('/entry/new?date=' + date);
  const addExpense = () => navigate('/expense/new?date=' + date);

  return (
    <div className="screen">
      <TopBar title={friendlyDate(date, today) === 'Today' ? 'Today' : weekdayLong(date)} subtitle={formatLong(date)} back="/journal" />
      <div className="content stack-lg day-page">
        <nav className="day-nav" aria-label="Change day">
          <button className="icon-btn" aria-label="Previous day" onClick={() => go(prev)}>
            <ChevronLeft size={22} />
          </button>
          <div className="day-nav-mid">
            <span className="day-nav-label">{friendlyDate(date, today)}</span>
            {date !== today && (
              <button className="link-btn small" onClick={() => go(today)}>
                Jump to today
              </button>
            )}
          </div>
          <button className="icon-btn" aria-label="Next day" disabled={!next} onClick={() => next && go(next)}>
            <ChevronRight size={22} />
          </button>
        </nav>

        {day.empty ? (
          <EmptyState
            icon={<CalendarDays size={28} />}
            title={date === today ? 'Nothing here yet today' : 'Nothing on this day'}
            text="Write about it or add what you spent, and it will show up here together."
            action={
              <div className="row-wrap day-empty-actions">
                <button className="btn btn-primary" onClick={write}>
                  <PenLine size={17} aria-hidden="true" /> Write about this day
                </button>
                <button className="btn" onClick={addExpense}>
                  <Wallet size={17} aria-hidden="true" /> Add expense on this day
                </button>
              </div>
            }
          />
        ) : (
          <>
            <section className="day-block" aria-labelledby="day-diary">
              <div className="card-head">
                <h2 id="day-diary">Diary</h2>
                <button className="card-link" onClick={write}>
                  {day.entries.length ? 'Add another' : 'Write about this day'}
                </button>
              </div>
              {day.entries.length ? (
                <div className="entry-list">
                  {day.entries.map((e) => (
                    <EntryCard key={e.id} entry={e} journalName={journalName(e.journalId)} />
                  ))}
                </div>
              ) : (
                <p className="small muted day-none">Nothing written on this day.</p>
              )}
            </section>

            <section className="day-block" aria-labelledby="day-money">
              <div className="card-head">
                <h2 id="day-money">Money</h2>
                <button className="card-link" onClick={addExpense}>
                  Add expense
                </button>
              </div>
              {day.money.length || day.transfers.length ? (
                <>
                  {day.money.length > 0 && (
                    <div className="day-totals">
                      <div className="day-total">
                        <span className="small muted">Spent</span>
                        <strong className="num">{money(day.spent, { maskable: true })}</strong>
                      </div>
                      {day.earned > 0 && (
                        <div className="day-total">
                          <span className="small muted">Earned</span>
                          <strong className="num good">{money(day.earned, { maskable: true })}</strong>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="list">
                    {day.money.map((x) => {
                      const cat = catOf(x.categoryId);
                      const why = x.type === 'expense' ? reasonOf(x.reason) : undefined;
                      return (
                        <button key={x.id} className="list-row" onClick={() => navigate('/expense/' + x.id)}>
                          <span className="list-icon" aria-hidden="true">
                            {cat.emoji}
                          </span>
                          <span className="grow">
                            <span className="block truncate tx-title">{x.note || cat.name}</span>
                            <span className="block small muted truncate">
                              {[x.note ? cat.name : null, x.type === 'income' ? 'Income' : null].filter(Boolean).join(' · ')}
                              {why && (
                                <span className="day-reason">
                                  {x.note || x.type === 'income' ? ' · ' : ''}
                                  <span aria-hidden="true">{why.emoji}</span> {why.label}
                                </span>
                              )}
                            </span>
                          </span>
                          <span className={'tx-amt num' + (x.type === 'income' ? ' good' : '')}>
                            {x.type === 'income' ? '+' : '−'}
                            {money(x.amount, { maskable: true })}
                          </span>
                        </button>
                      );
                    })}
                    {day.transfers.map((t) => (
                      <button key={t.id} className="list-row" onClick={() => navigate('/wallets')}>
                        <span className="list-icon" aria-hidden="true">
                          <ArrowLeftRight size={18} />
                        </span>
                        <span className="grow">
                          <span className="block truncate tx-title">
                            {walletName(t.fromWalletId)} → {walletName(t.toWalletId)}
                          </span>
                          <span className="block small muted truncate">{t.note || 'Transfer'}</span>
                        </span>
                        <span className="tx-amt num">{money(t.amount, { maskable: true })}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="small muted day-none">No spending recorded on this day.</p>
              )}
            </section>

            {day.notes.length > 0 && (
              <section className="day-block" aria-labelledby="day-notes">
                <div className="card-head">
                  <h2 id="day-notes">Notes</h2>
                </div>
                <div className="list">
                  {day.notes.map(({ note, how }) => (
                    <button key={note.id} className="list-row" onClick={() => navigate('/note/' + note.id)}>
                      <span className="list-icon" aria-hidden="true">
                        <StickyNote size={18} />
                      </span>
                      <span className="grow">
                        <span className="block truncate tx-title">{noteTitle(note)}</span>
                        <span className="block small muted">{how === 'created' ? 'Created' : 'Edited'} this day</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function noteTitle(n: Note): string {
  return (
    n.title.trim() ||
    n.body.trim().split('\n')[0]?.slice(0, 80) ||
    n.checklist?.find((c) => c.text.trim())?.text ||
    'Untitled note'
  );
}
