import { useMemo } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  ChevronRight,
  Download,
  Lock,
  PenLine,
  Pin,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  StickyNote,
  Wallet,
} from 'lucide-react';
import { MoodPicker, TopBar, useMoney } from '../components/ui';
import { EntryCard } from '../components/diary/EntryCard';
import { linkTo } from '../components/diary/nav';
import { BillsDueList, billsTotal } from '../components/money/BillsDue';
import { GoalMeter } from '../components/money/GoalMeter';
import { addDays, formatLong, formatMonth, greeting, monthOf, todayStr, weekdayShort } from '../lib/dates';
import { useInstallPrompt } from '../lib/install';
import { navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import { dailyMood, monthSummary, onThisDay, streaks } from '../lib/stats';
import type { Goal, Note } from '../lib/types';
import { netWorth, topGoal, upcomingBills } from '../lib/wallets';
import '../styles/diary.css';
import '../styles/home.css';
import '../styles/wallets.css';

export default function Home() {
  const { settings, entries, expenses, notes, journals, lock, wallets, transfers, goals, recurring } = useDiary();
  const money = useMoney();
  const { canInstall, install, needsIOSHelp } = useInstallPrompt();

  const today = todayStr();
  const month = monthOf(today);

  const todays = useMemo(() => entries.filter((e) => e.date === today), [entries, today]);
  const streak = useMemo(() => streaks(entries.map((e) => e.date), today), [entries, today]);
  const moods = useMemo(() => dailyMood(entries), [entries]);
  const written = useMemo(() => new Set(entries.map((e) => e.date)), [entries]);
  const summary = useMemo(() => monthSummary(expenses, month), [expenses, month]);
  const otd = useMemo(() => onThisDay(entries, today).slice(0, 3), [entries, today]);
  const bills = useMemo(
    () => upcomingBills(recurring, expenses, today, settings.billsAheadDays ?? 7),
    [recurring, expenses, today, settings.billsAheadDays],
  );
  const hasWallets = wallets.some((w) => !w.archived);
  const worth = useMemo(() => netWorth(wallets, expenses, transfers), [wallets, expenses, transfers]);
  const goal = useMemo(() => topGoal(goals), [goals]);
  const pinned = notes.filter((n) => n.pinned).slice(0, 3);
  const recent = entries.filter((e) => e.date !== today).slice(0, 3);
  const isFirstRun = !entries.length && !expenses.length && !notes.length;
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const journalName = (id: string) => (journals.length > 1 ? journals.find((j) => j.id === id)?.name : undefined);

  // The review of the week that just ended is the main thing to look at on Sundays and Mondays.
  const reviewReady = [0, 1].includes(new Date().getDay());

  const hello = greeting() + (settings.name.trim() ? `, ${settings.name.trim()}` : '');

  return (
    <div className="screen">
      <TopBar
        title={hello}
        subtitle={formatLong(today)}
        actions={
          <>
            <button className="icon-btn" aria-label="Search" title="Search" onClick={() => navigate('/search')}>
              <Search size={21} />
            </button>
            <button className="icon-btn" aria-label="Lock diary" title="Lock diary" onClick={() => void lock()}>
              <Lock size={21} />
            </button>
          </>
        }
      />

      <div className="content home">
        <div className="home-actions">
          <button className="quick" onClick={() => navigate('/entry/new')}>
            <span className="quick-icon" aria-hidden="true">
              <PenLine size={21} />
            </span>
            Write entry
          </button>
          <button className="quick" onClick={() => navigate('/expense/new')}>
            <span className="quick-icon" aria-hidden="true">
              <Wallet size={21} />
            </span>
            Add expense
          </button>
          <button className="quick" onClick={() => navigate('/note/new')}>
            <span className="quick-icon" aria-hidden="true">
              <StickyNote size={21} />
            </span>
            New note
          </button>
        </div>

        <div className="home-grid">
          {isFirstRun && (
            <section className="card welcome-card span-2" aria-label="Welcome">
              <h2>Welcome{settings.name.trim() ? `, ${settings.name.trim()}` : ''} 👋</h2>
              <p className="muted">
                This is your private space. Write about your day, keep track of your money and save notes, all locked
                with your password.
              </p>
              <ul className="welcome-tips">
                <li>
                  <ShieldCheck size={18} aria-hidden="true" />
                  <span>Everything is encrypted on this device. Nobody else can read it, not even us.</span>
                </li>
                <li>
                  <Download size={18} aria-hidden="true" />
                  <span>
                    Make a backup now and then from <a {...linkTo('/settings')}>Settings</a>, so you never lose your diary.
                  </span>
                </li>
                {canInstall && (
                  <li>
                    <Smartphone size={18} aria-hidden="true" />
                    <span className="grow">Install the app for one-tap access, even offline.</span>
                    <button className="btn btn-sm btn-primary" onClick={() => void install()}>
                      Install app
                    </button>
                  </li>
                )}
                {needsIOSHelp && (
                  <li>
                    <Smartphone size={18} aria-hidden="true" />
                    <span>
                      Install it on your iPhone: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.{' '}
                      <a {...linkTo('/settings')}>Steps</a>
                    </span>
                  </li>
                )}
              </ul>
            </section>
          )}

          {/* Today */}
          <section className="card today-card" aria-label="Today">
            {todays.length === 0 ? (
              <>
                <h2 className="card-title">How are you feeling today?</h2>
                <p className="small muted" style={{ marginBottom: 12 }}>
                  Tap a mood to start today's entry.
                </p>
                <MoodPicker value={null} compact onChange={(m) => m && navigate(`/entry/new?mood=${m}`)} />
              </>
            ) : (
              <>
                <div className="card-head">
                  <h2>Today</h2>
                  <button className="card-link" onClick={() => navigate('/entry/new')}>
                    Add another
                  </button>
                </div>
                <div className="entry-list">
                  {todays.slice(0, 2).map((e) => (
                    <EntryCard key={e.id} entry={e} journalName={journalName(e.journalId)} />
                  ))}
                </div>
                {todays.length > 2 && (
                  <a className="card-link block" style={{ marginTop: 8 }} {...linkTo(`/day/${today}`)}>
                    +{todays.length - 2} more today
                  </a>
                )}
              </>
            )}
          </section>

          {/* Streak */}
          <section className="card streak-card" aria-label="Writing streak">
            <div className="row between">
              <div>
                <div className="streak-num">
                  {streak.current > 0 ? `🔥 ${streak.current}-day streak` : 'Start a streak'}
                </div>
                <div className="small muted">
                  {streak.current > 0
                    ? `Longest: ${streak.longest} ${streak.longest === 1 ? 'day' : 'days'}`
                    : written.size
                      ? `Longest so far: ${streak.longest} ${streak.longest === 1 ? 'day' : 'days'}`
                      : 'Write today to begin.'}
                </div>
              </div>
            </div>
            <div className="week-strip" aria-label="Last 7 days">
              {week.map((d) => {
                const mood = moods.get(d);
                const done = written.has(d);
                return (
                  <div
                    key={d}
                    className={'week-day' + (d === today ? ' is-today' : '')}
                    title={formatLong(d) + (done ? ' — written' : '')}
                  >
                    <span
                      className={'week-dot' + (done ? ' done' : '')}
                      data-mood={mood ?? undefined}
                      aria-label={done ? `${weekdayShort(d)}: written` : `${weekdayShort(d)}: not written`}
                      role="img"
                    />
                    <span aria-hidden="true">{weekdayShort(d).slice(0, 2)}</span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Today at a glance + weekly review */}
          <nav className="list home-links span-2" aria-label="Your day and week">
            <a className="list-row" {...linkTo(`/day/${today}`)}>
              <span className="list-icon" aria-hidden="true">
                <CalendarRange size={20} />
              </span>
              <span className="grow">
                <span className="block home-link-title">Today at a glance</span>
                <span className="block small muted truncate">What you wrote, spent and noted today</span>
              </span>
              <ChevronRight size={18} className="faint" aria-hidden="true" />
            </a>
            <a className={'list-row' + (reviewReady ? ' home-link-ready' : '')} {...linkTo('/review')}>
              <span className="list-icon" aria-hidden="true">
                <Sparkles size={20} />
              </span>
              <span className="grow">
                <span className="block home-link-title">
                  Your weekly review
                  {reviewReady && <span className="home-link-badge">Ready</span>}
                </span>
                <span className="block small muted truncate">Mood, writing and spending for the week</span>
              </span>
              <ChevronRight size={18} className="faint" aria-hidden="true" />
            </a>
          </nav>

          {/* Money this month */}
          <MoneyCard
            month={month}
            spent={summary.spent}
            income={summary.income}
            budget={settings.monthlyBudget}
            money={money}
          />

          {/* Bills coming up */}
          {bills.length > 0 && (
            <section className="card" aria-label="Bills due soon">
              <div className="card-head">
                <h2>Bills due soon</h2>
                <span className="small muted num">{money(billsTotal(bills), { maskable: true })}</span>
              </div>
              <BillsDueList
                bills={bills.slice(0, 4)}
                categories={settings.categories}
                format={(v) => money(v, { maskable: true })}
              />
              {bills.length > 4 && (
                <a className="card-link small" {...linkTo('/recurring')}>
                  +{bills.length - 4} more
                </a>
              )}
            </section>
          )}

          {/* Net worth and savings */}
          {(hasWallets || goal) && <SavingsCard worth={hasWallets ? worth : null} goal={goal} money={money} />}

          {/* On this day */}
          {otd.length > 0 && (
            <section className="card" aria-label="On this day">
              <div className="card-head">
                <h2>On this day</h2>
              </div>
              <div className="entry-list">
                {otd.map((e) => {
                  const years = Number(today.slice(0, 4)) - Number(e.date.slice(0, 4));
                  return (
                    <EntryCard
                      key={e.id}
                      entry={e}
                      label={`${years} ${years === 1 ? 'year' : 'years'} ago`}
                      journalName={journalName(e.journalId)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {/* Pinned notes */}
          {pinned.length > 0 && (
            <section className="card" aria-label="Pinned notes">
              <div className="card-head">
                <h2>Pinned notes</h2>
                <a className="card-link" {...linkTo('/notes')}>
                  All notes
                </a>
              </div>
              <div className="note-minis">
                {pinned.map((n) => (
                  <NoteMini key={n.id} note={n} />
                ))}
              </div>
            </section>
          )}

          {/* Recent entries */}
          {recent.length > 0 && (
            <section className="card span-2" aria-label="Recent entries">
              <div className="card-head">
                <h2>Recent entries</h2>
                <a className="card-link" {...linkTo('/journal')}>
                  See all
                </a>
              </div>
              <div className="entry-list">
                {recent.map((e) => (
                  <EntryCard key={e.id} entry={e} journalName={journalName(e.journalId)} />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function MoneyCard({
  month,
  spent,
  income,
  budget,
  money,
}: {
  month: string;
  spent: number;
  income: number;
  budget: number | null;
  money: ReturnType<typeof useMoney>;
}) {
  const pct = budget ? spent / budget : 0;
  const meterClass = pct > 1 ? 'meter over' : pct >= 0.8 ? 'meter warn' : 'meter';
  return (
    <section className="card money-card" aria-label="Money this month">
      <div className="card-head">
        <h2>{formatMonth(month)}</h2>
        <a className="card-link row" style={{ gap: 2 }} {...linkTo('/money')}>
          Details <ChevronRight size={16} aria-hidden="true" />
        </a>
      </div>
      <div className="small muted">Spent</div>
      <div className="money-hero">{money(spent, { maskable: true })}</div>
      <div className="money-sub">
        <span>
          Income <strong className="good">{money(income, { maskable: true })}</strong>
        </span>
        <span>
          Balance <strong>{money(income - spent, { maskable: true })}</strong>
        </span>
      </div>
      {budget ? (
        <div className="budget">
          <div
            className={meterClass}
            role="progressbar"
            aria-label="Monthly budget used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pct * 100)}
          >
            <span style={{ width: Math.min(100, pct * 100) + '%' }} />
          </div>
          <div className="budget-line">
            {pct > 1 ? (
              <span className="over-label">
                <AlertTriangle size={14} aria-hidden="true" /> Over budget by {money(spent - budget, { maskable: true })}
              </span>
            ) : pct >= 0.8 ? (
              <span className="warn-label">
                <AlertTriangle size={14} aria-hidden="true" /> {Math.round(pct * 100)}% used ·{' '}
                {money(budget - spent, { maskable: true })} left
              </span>
            ) : (
              <span>
                {money(budget - spent, { maskable: true })} left of {money(budget, { maskable: true })}
              </span>
            )}
          </div>
        </div>
      ) : (
        <p className="small muted" style={{ margin: '10px 0 0' }}>
          Tip: set a monthly budget in <a {...linkTo('/settings')}>Settings</a> to see how much is left.
        </p>
      )}
    </section>
  );
}

function SavingsCard({
  worth,
  goal,
  money,
}: {
  worth: number | null;
  goal: Goal | null;
  money: ReturnType<typeof useMoney>;
}) {
  const masked = (v: number) => (v < 0 ? '−' + money(-v, { maskable: true }) : money(v, { maskable: true }));
  return (
    <section className="card savings-card" aria-label="Savings and wallets">
      {worth !== null && (
        <a className="networth-tile" {...linkTo('/wallets')}>
          <span className="small muted">Net worth</span>
          <span className={'networth-num num' + (worth < 0 ? ' danger-text' : '')}>{masked(worth)}</span>
        </a>
      )}
      {goal && (
        <a className="goal-mini" {...linkTo('/goals')}>
          <span className="goal-mini-name">
            <span aria-hidden="true">{goal.emoji}</span> {goal.name}
          </span>
          <GoalMeter goal={goal} format={(v) => money(v, { maskable: true })} compact />
        </a>
      )}
    </section>
  );
}

function NoteMini({ note }: { note: Note }) {
  const firstItem = note.checklist?.find((c) => c.text.trim())?.text;
  const title = note.title.trim() || note.body.trim().split('\n')[0] || firstItem || 'Untitled note';
  const done = note.checklist?.filter((c) => c.done).length ?? 0;
  const preview = note.checklist
    ? `${done}/${note.checklist.length} done`
    : note.title.trim()
      ? note.body.replace(/\s+/g, ' ').trim().slice(0, 90)
      : '';
  return (
    <a {...linkTo('/note/' + note.id)} className="note-mini" style={{ background: `var(--note-${note.color})` }}>
      <span className="note-mini-title">
        <Pin size={13} aria-hidden="true" /> {title}
      </span>
      {preview && <span className="note-mini-preview">{preview}</span>}
    </a>
  );
}
