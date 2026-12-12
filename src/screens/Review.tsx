import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, History, Lock, PenLine, Sparkles, Star } from 'lucide-react';
import { MoodStrip, RankedBars, StatTile } from '../components/charts';
import { EmptyState, Spinner, TopBar, moodOf, useMoney } from '../components/ui';
import { addDays, friendlyDate, formatMedium, todayStr, weekdayShort } from '../lib/dates';
import { UNKNOWN_CATEGORY } from '../lib/defaults';
import { summarizeOnDevice, summarizerAvailability, type AIAvailability } from '../lib/onDeviceAI';
import { weekFromParam, weekLabel, weekReview, weekText } from '../lib/review';
import { navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import type { Entry, Mood } from '../lib/types';
import '../styles/insights.css';

const fmtInt = (n: number) => new Intl.NumberFormat().format(n);

function entryTitle(e: Entry): string {
  const t = e.title.trim();
  if (t) return t;
  const b = e.body.trim().replace(/\s+/g, ' ');
  return b ? (b.length > 60 ? b.slice(0, 57) + '…' : b) : 'Untitled entry';
}

export default function Review({ query }: { query: URLSearchParams }) {
  const { entries, expenses, notes, settings } = useDiary();
  const money = useMoney();
  const today = todayStr();
  const start = weekFromParam(query.get('week'), today);
  const r = useMemo(() => weekReview(entries, expenses, notes, start, today), [entries, expenses, notes, start, today]);
  const text = useMemo(() => weekText(entries, start), [entries, start]);
  const cats = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);
  const catOf = (id: string) => cats.get(id) ?? UNKNOWN_CATEGORY;

  const goWeek = (s: string) => navigate(`/review?week=${s}`, { replace: true });
  const avgMood = r.moodAvg !== null ? moodOf(Math.round(r.moodAvg) as Mood) : null;

  return (
    <div className="screen">
      <TopBar title="Weekly review" back="/insights" />
      <div className="content stack-lg review">
        <div className="review-nav">
          <button className="icon-btn" aria-label="Previous week" onClick={() => goWeek(addDays(start, -7))}>
            <ChevronLeft size={20} />
          </button>
          <div className="review-week">
            <strong className="num">{weekLabel(start)}</strong>
            <span className="small muted">{r.isCurrent ? 'This week' : addDays(start, 7) === weekFromParam(null, today) ? 'Last week' : ' '}</span>
          </div>
          <button className="icon-btn" aria-label="Next week" disabled={r.isCurrent} onClick={() => goWeek(addDays(start, 7))}>
            <ChevronRight size={20} />
          </button>
        </div>

        {!r.hasData ? (
          <EmptyState
            icon={<History size={30} />}
            title="Nothing recorded this week"
            text={r.isCurrent ? 'Write an entry or add an expense, and your week will come together here.' : 'No entries, spending or notes in this week.'}
            action={
              r.isCurrent ? (
                <button className="btn btn-primary" onClick={() => navigate('/entry/new')}>
                  <PenLine size={18} aria-hidden="true" /> Write today&apos;s entry
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <WeekSummary key={start} text={text} />

            <div className="insight-tiles">
              <StatTile label="Entries" value={fmtInt(r.entries)} />
              <StatTile label="Words" value={fmtInt(r.words)} />
              <StatTile label="Days written" value={`${r.daysWritten} of 7`} />
              <StatTile label="Streak" value={`🔥 ${r.streak} day${r.streak === 1 ? '' : 's'}`} sub={r.isCurrent ? 'As of today' : 'At the end of the week'} />
              <StatTile label="Notes added" value={fmtInt(r.notesCreated)} />
              <StatTile label="Spent" value={money(r.spent)} />
            </div>

            <section className="card stack" aria-labelledby="rv-mood">
              <div className="card-head">
                <h2 id="rv-mood">Mood</h2>
              </div>
              {avgMood && r.moodAvg !== null ? (
                <div className="mood-avg">
                  <span className="mood-avg-emoji" aria-hidden="true">
                    {avgMood.emoji}
                  </span>
                  <span>
                    <span className="block small muted">Average mood this week</span>
                    <strong>
                      {avgMood.label} · {r.moodAvg.toFixed(1)} / 5
                    </strong>
                    <MoodChange now={r.moodAvg} before={r.prevMoodAvg} />
                  </span>
                </div>
              ) : (
                <p className="small muted">No moods recorded this week. Pick a mood when you write.</p>
              )}
              <MoodStrip
                days={r.moodByDay}
                dayLabel={weekdayShort}
                onDayClick={(d) => {
                  const e = entries.filter((x) => x.date === d).at(-1);
                  if (e) navigate(`/entry/${e.id}`);
                }}
              />
            </section>

            <section className="card stack" aria-labelledby="rv-money">
              <div className="card-head">
                <h2 id="rv-money">Money</h2>
              </div>
              <div className="review-spent">
                <span className="small muted block">Spent this week</span>
                <strong className="review-big num">{money(r.spent)}</strong>
                <SpendChange pct={r.spentChangePct} prev={r.prevSpent} spent={r.spent} money={money} />
                {r.income > 0 && <span className="small muted block">Income: {money(r.income)}</span>}
              </div>
              {r.topCategories.length > 0 && (
                <RankedBars
                  label="Top categories this week"
                  total={r.spent}
                  format={(v) => money(v)}
                  items={r.topCategories.map((c) => ({
                    key: c.categoryId,
                    label: catOf(c.categoryId).name,
                    emoji: catOf(c.categoryId).emoji,
                    value: c.amount,
                  }))}
                />
              )}
              {r.impulse > 0 && (
                <p className="review-line">
                  <span aria-hidden="true">⚡</span> Impulse buys: <strong className="num">{money(r.impulse)}</strong> ({r.impulseCount}{' '}
                  {r.impulseCount === 1 ? 'purchase' : 'purchases'})
                </p>
              )}
              {r.biggest && (
                <a className="review-line review-link-row" href={`#/expense/${r.biggest.id}`}>
                  <span aria-hidden="true">{catOf(r.biggest.categoryId).emoji}</span>
                  <span className="grow truncate">
                    Biggest expense: {r.biggest.note.trim() || catOf(r.biggest.categoryId).name}
                    <span className="faint"> · {friendlyDate(r.biggest.date, today)}</span>
                  </span>
                  <strong className="num">{money(r.biggest.amount)}</strong>
                </a>
              )}
              {r.spent === 0 && <p className="small muted">No spending recorded this week.</p>}
            </section>

            {r.highlights.length > 0 && (
              <section className="card stack" aria-labelledby="rv-high">
                <div className="card-head">
                  <h2 id="rv-high">Highlights</h2>
                </div>
                <ul className="review-entries">
                  {r.highlights.map((e) => (
                    <EntryLink key={e.id} e={e} today={today} />
                  ))}
                </ul>
              </section>
            )}

            {r.onThisWeek.length > 0 && (
              <section className="card stack" aria-labelledby="rv-past">
                <div className="card-head">
                  <h2 id="rv-past">This week in past years</h2>
                </div>
                <ul className="review-entries">
                  {r.onThisWeek.map((e) => (
                    <EntryLink key={e.id} e={e} today={today} long />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function EntryLink({ e, today, long }: { e: Entry; today: string; long?: boolean }) {
  const m = moodOf(e.mood);
  return (
    <li>
      <a className="review-link-row" href={`#/entry/${e.id}`}>
        <span className="review-entry-mood" aria-hidden="true">
          {e.favorite ? <Star size={16} className="review-star" /> : m?.emoji ?? '📝'}
        </span>
        <span className="grow">
          <span className="block truncate review-entry-title">{entryTitle(e)}</span>
          <span className="small muted">
            {long ? formatMedium(e.date) : friendlyDate(e.date, today)}
            {m ? ` · ${m.emoji} ${m.label}` : ''}
            {e.favorite ? ' · Favourite' : ''}
          </span>
        </span>
        <ArrowRight size={16} aria-hidden="true" className="faint" />
      </a>
    </li>
  );
}

function MoodChange({ now, before }: { now: number; before: number | null }) {
  if (before === null) return <span className="block small faint">No moods last week to compare.</span>;
  const d = now - before;
  if (Math.abs(d) < 0.25) return <span className="block small muted">About the same as last week ({before.toFixed(1)})</span>;
  return (
    <span className="block small muted change">
      {d > 0 ? <ArrowUpRight size={15} aria-hidden="true" /> : <ArrowDownRight size={15} aria-hidden="true" />}
      {d > 0 ? 'Better' : 'Lower'} than last week ({before.toFixed(1)} → {now.toFixed(1)})
    </span>
  );
}

function SpendChange({
  pct,
  prev,
  spent,
  money,
}: {
  pct: number | null;
  prev: number;
  spent: number;
  money: (v: number) => string;
}) {
  if (pct === null) return <span className="small faint block">Nothing spent the week before.</span>;
  const p = Math.round(Math.abs(pct));
  if (p < 1) return <span className="small muted block">Same as last week ({money(prev)})</span>;
  const up = spent > prev;
  return (
    <span className="small muted block change">
      {up ? <ArrowUpRight size={15} aria-hidden="true" /> : <ArrowDownRight size={15} aria-hidden="true" />}
      {p}% {up ? 'more' : 'less'} than last week ({money(prev)})
    </span>
  );
}

// ---------------------------------------------------------------------------
// On-device summary (only shown when the browser has a built-in model)

function WeekSummary({ text }: { text: string }) {
  const [avail, setAvail] = useState<AIAvailability>('unavailable');
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState<number | null>(null);
  const [summary, setSummary] = useState('');

  useEffect(() => {
    let live = true;
    void summarizerAvailability().then((a) => live && setAvail(a));
    return () => {
      live = false;
    };
  }, []);

  if (avail === 'unavailable' || !text.trim()) return null;

  async function run() {
    setState('working');
    setProgress(null);
    try {
      const s = await summarizeOnDevice(text, { onProgress: (p) => setProgress(p < 1 ? p : null) });
      setSummary(s);
      setState(s ? 'done' : 'error');
      setAvail('available');
    } catch (e) {
      console.warn('On-device summary failed', e);
      setState('error');
    }
  }

  return (
    <section className="card stack review-ai" aria-labelledby="rv-ai">
      <div className="card-head">
        <h2 id="rv-ai" className="mm-title">
          <span className="mm-icon" aria-hidden="true">
            <Sparkles size={18} />
          </span>
          Your week in a few lines
        </h2>
      </div>
      <p className="small muted mm-sub">
        <Lock size={13} aria-hidden="true" /> Runs on your device. Nothing is sent anywhere.
      </p>
      {state === 'done' ? (
        <p className="review-summary">{summary}</p>
      ) : state === 'working' ? (
        <Spinner
          label={progress !== null ? `Getting the on-device model ready… ${Math.round(progress * 100)}%` : 'Summarizing on your device…'}
        />
      ) : (
        <>
          <button className="btn" onClick={() => void run()}>
            <Sparkles size={16} aria-hidden="true" /> Summarize my week
          </button>
          {avail !== 'available' && (
            <span className="small faint">The first time, your browser downloads its built-in model. After that it works offline.</span>
          )}
          {state === 'error' && <span className="small muted">Couldn&apos;t summarize on this device right now.</span>}
        </>
      )}
    </section>
  );
}
