import { useMemo, useState } from 'react';
import { BarChart3, CalendarRange, ChevronLeft, ChevronRight, Lock, PenLine, Sparkles } from 'lucide-react';
import { ColumnChart, MoodBars, RankedBars, StatTile, ValueBars, YearPixels } from '../components/charts';
import { EmptyState, Segmented, TopBar, moodOf, useMoney } from '../components/ui';
import { addDays, formatMonth, formatMonthShort, monthOf, todayStr } from '../lib/dates';
import { MOODS, UNKNOWN_CATEGORY } from '../lib/defaults';
import {
  MIN_DAYS,
  MOOD_GROUPS,
  REASONS,
  daysStillNeeded,
  moodMoney,
  moodMoneySentences,
  spendingReasons,
  weekdaySpending,
} from '../lib/insights';
import { weekLabel, weekStart } from '../lib/review';
import { navigate } from '../lib/router';
import { dailyMood, monthlyTotals, moodStats, streaks, topTags, writingTotals } from '../lib/stats';
import { useDiary } from '../lib/store';
import type { Mood } from '../lib/types';
import '../styles/insights.css';

type Range = '30' | '365' | 'all';
type MMRange = '90' | '365' | 'all';

const fmtInt = (n: number) => new Intl.NumberFormat().format(n);

export default function Insights() {
  const { entries, expenses, settings } = useDiary();
  const money = useMoney();
  const today = todayStr();
  const thisYear = Number(today.slice(0, 4));
  const [range, setRange] = useState<Range>('30');
  const [year, setYear] = useState(thisYear);

  const totals = useMemo(() => writingTotals(entries), [entries]);
  const streak = useMemo(() => streaks(entries.map((e) => e.date), today), [entries, today]);
  const moodFrom = range === '30' ? addDays(today, -29) : range === '365' ? addDays(today, -364) : undefined;
  const mood = useMemo(() => moodStats(entries, moodFrom, today), [entries, moodFrom, today]);
  const avg30 = useMemo(() => moodStats(entries, addDays(today, -29), today).average, [entries, today]);
  const daily = useMemo(() => dailyMood(entries), [entries]);
  const tags = useMemo(() => topTags(entries, 12), [entries]);
  const firstYear = useMemo(
    () => entries.reduce((min, e) => Math.min(min, Number(e.date.slice(0, 4))), thisYear),
    [entries, thisYear],
  );

  const thisMonth = monthOf(today);
  const trend = useMemo(() => monthlyTotals(expenses, thisMonth, 12), [expenses, thisMonth]);
  const spendingExpenses = useMemo(() => expenses.filter((x) => x.type === 'expense'), [expenses]);
  const firstDataIdx = trend.findIndex((t) => t.spent > 0);
  const monthsWithData = firstDataIdx < 0 ? 0 : trend.length - firstDataIdx;
  const avgMonthly = monthsWithData ? Math.round(trend.slice(firstDataIdx).reduce((s, t) => s + t.spent, 0) / monthsWithData) : 0;

  const yearCats = useMemo(() => {
    const y = String(thisYear);
    const by = new Map<string, number>();
    let total = 0;
    for (const x of spendingExpenses) {
      if (!x.date.startsWith(y)) continue;
      by.set(x.categoryId, (by.get(x.categoryId) ?? 0) + x.amount);
      total += x.amount;
    }
    const cats = new Map(settings.categories.map((c) => [c.id, c]));
    const items = [...by.entries()]
      .map(([id, value]) => {
        const c = cats.get(id) ?? UNKNOWN_CATEGORY;
        return { key: id, label: c.name, emoji: c.emoji, value };
      })
      .sort((a, b) => b.value - a.value);
    return { items, total };
  }, [spendingExpenses, settings.categories, thisYear]);

  const avgMood = avg30 !== null ? moodOf(Math.round(avg30) as Mood) : null;

  return (
    <div className="screen">
      <TopBar title="Insights" />
      <div className="content stack-lg">
        <a className="card review-link" href="#/review">
          <span className="review-link-icon" aria-hidden="true">
            <CalendarRange size={22} />
          </span>
          <span className="grow">
            <strong className="block">Your weekly review</strong>
            <span className="small muted">Writing, mood and money for {weekLabel(weekStart(today))}</span>
          </span>
          <ChevronRight size={20} aria-hidden="true" className="faint" />
        </a>

        <MoodMoneyCard />

        <h2 className="section-title">Writing</h2>
        {entries.length === 0 ? (
          <EmptyState
            icon={<PenLine size={30} />}
            title="Start writing to see your insights"
            text="Your streaks, moods and favourite topics will show up here."
            action={
              <button className="btn btn-primary" onClick={() => navigate('/entry/new')}>
                Write your first entry
              </button>
            }
          />
        ) : (
          <>
            <div className="insight-tiles">
              <StatTile label="Current streak" value={`🔥 ${streak.current} day${streak.current === 1 ? '' : 's'}`} />
              <StatTile label="Longest streak" value={`${streak.longest} day${streak.longest === 1 ? '' : 's'}`} />
              <StatTile label="Entries" value={fmtInt(totals.entries)} />
              <StatTile label="Words" value={fmtInt(totals.words)} />
              <StatTile label="Days written" value={fmtInt(totals.days)} />
              <StatTile label="Photos" value={fmtInt(totals.photos)} />
            </div>

            <section className="card stack" aria-labelledby="mood-title">
              <div className="card-head wrap">
                <h2 id="mood-title">Mood</h2>
                <Segmented<Range>
                  ariaLabel="Mood range"
                  value={range}
                  onChange={setRange}
                  options={[
                    { value: '30', label: '30 days' },
                    { value: '365', label: '1 year' },
                    { value: 'all', label: 'All time' },
                  ]}
                />
              </div>
              {avgMood && avg30 !== null && (
                <div className="mood-avg">
                  <span className="mood-avg-emoji" aria-hidden="true">
                    {avgMood.emoji}
                  </span>
                  <span>
                    <span className="block small muted">Average mood, last 30 days</span>
                    <strong>
                      {avgMood.label} · {avg30.toFixed(1)} / 5
                    </strong>
                  </span>
                </div>
              )}
              {mood.total > 0 ? (
                <MoodBars counts={mood.counts} total={mood.total} />
              ) : (
                <p className="muted small">No moods recorded in this period. Pick a mood when you write an entry.</p>
              )}
            </section>

            <section className="card" aria-labelledby="pixels-title">
              <div className="card-head wrap">
                <h2 id="pixels-title">Year in pixels</h2>
                <div className="row year-switch">
                  <button className="icon-btn" aria-label="Previous year" disabled={year <= firstYear} onClick={() => setYear((y) => y - 1)}>
                    <ChevronLeft size={20} />
                  </button>
                  <span className="num year-label">{year}</span>
                  <button className="icon-btn" aria-label="Next year" disabled={year >= thisYear} onClick={() => setYear((y) => y + 1)}>
                    <ChevronRight size={20} />
                  </button>
                </div>
              </div>
              <YearPixels
                year={year}
                moods={daily}
                onDayClick={(d) => {
                  // entries are newest first; open the earliest entry of that day
                  const e = entries.filter((x) => x.date === d).at(-1);
                  if (e) navigate(`/entry/${e.id}`);
                }}
              />
            </section>

            {tags.length > 0 && (
              <section className="card" aria-labelledby="tags-title">
                <div className="card-head">
                  <h2 id="tags-title">Top tags</h2>
                </div>
                <div className="row-wrap">
                  {tags.map((t) => (
                    <a key={t.tag} className="tag-link" href={`#/journal?tag=${encodeURIComponent(t.tag)}`}>
                      #{t.tag} <span className="faint num">{t.count}</span>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <h2 className="section-title">Money</h2>
        {spendingExpenses.length === 0 ? (
          <EmptyState
            icon={<BarChart3 size={30} />}
            title="No spending yet"
            text="Add expenses in Money to see your trends here."
          />
        ) : (
          <>
            <div className="grid-2">
              <StatTile label="Average per month" value={money(avgMonthly)} sub={`Over ${monthsWithData} month${monthsWithData === 1 ? '' : 's'}`} />
              <StatTile label={`Spent in ${thisYear}`} value={money(yearCats.total)} />
            </div>
            <section className="card" aria-labelledby="trend12-title">
              <div className="card-head">
                <h2 id="trend12-title">Last 12 months</h2>
              </div>
              <ColumnChart
                title="Spending in the last 12 months"
                data={trend.map((t) => ({ key: t.month, label: formatMonthShort(t.month), fullLabel: formatMonth(t.month), value: t.spent }))}
                highlightKey={thisMonth}
                format={(v) => money(v)}
                formatAxis={(v) => money(v, { compact: true })}
              />
            </section>
            {yearCats.items.length > 0 && (
              <section className="card" aria-labelledby="topcats-title">
                <div className="card-head">
                  <h2 id="topcats-title">Top categories in {thisYear}</h2>
                </div>
                <RankedBars label={`Top categories in ${thisYear}`} items={yearCats.items.slice(0, 5)} total={yearCats.total} format={(v) => money(v)} />
              </section>
            )}
            <ReasonsCard />
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mood & money: the feature only a diary that also tracks money can offer.

function MoodMoneyCard() {
  const { entries, expenses, settings } = useDiary();
  const money = useMoney();
  const today = todayStr();
  const [range, setRange] = useState<MMRange>('all');
  const from = range === '90' ? addDays(today, -89) : range === '365' ? addDays(today, -364) : undefined;

  const mm = useMemo(() => moodMoney(entries, expenses, { from, to: today }), [entries, expenses, from, today]);
  const weekdays = useMemo(() => weekdaySpending(expenses, { from, to: today }), [expenses, from, today]);
  const cats = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);
  const catOf = (id: string) => cats.get(id) ?? UNKNOWN_CATEGORY;
  const sentences = moodMoneySentences(
    mm,
    { money: (v) => money(v), categoryName: (id) => catOf(id).name },
    weekdays,
  );
  const need = daysStillNeeded(mm);
  const rising = mm.categories.filter((c) => c.diff > 0).slice(0, 3);

  return (
    <section className="card stack mm-card" aria-labelledby="mm-title">
      <div className="card-head wrap mm-head">
        <h2 id="mm-title" className="mm-title">
          <span className="mm-icon" aria-hidden="true">
            <Sparkles size={18} />
          </span>
          Mood &amp; money
        </h2>
        <Segmented<MMRange>
          ariaLabel="Mood and money range"
          value={range}
          onChange={setRange}
          options={[
            { value: '90', label: '90 days' },
            { value: '365', label: '1 year' },
            { value: 'all', label: 'All time' },
          ]}
        />
      </div>
      <p className="small muted mm-sub">
        <Lock size={13} aria-hidden="true" /> How your mood and your spending connect. Worked out on this device, never uploaded.
      </p>

      {sentences.length > 0 && (
        <ul className="mm-findings">
          {sentences.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}

      {mm.enough ? (
        <>
          <ValueBars
            label="Average spent per day, by mood"
            format={(v) => money(v)}
            items={MOOD_GROUPS.filter((g) => mm.groups[g.group].days >= MIN_DAYS).map((g) => ({
              key: g.group,
              text: `${g.label} days`,
              label: (
                <>
                  <span aria-hidden="true">{g.moods.map((m) => MOODS.find((x) => x.value === m)!.emoji).join('')}</span>{' '}
                  {g.label} <span className="faint">({g.moods.map((m) => MOODS.find((x) => x.value === m)!.label).join(', ')})</span>
                </>
              ),
              value: mm.groups[g.group].avgPerDay,
              sub: `${mm.groups[g.group].days} day${mm.groups[g.group].days === 1 ? '' : 's'}`,
            }))}
          />
          <p className="small faint">Average spent per day. Days with a mood but no spending count as zero.</p>
          {rising.length > 0 && (
            <div className="mm-rising">
              <h3 className="small muted">Goes up most on low-mood days</h3>
              <ul>
                {rising.map((c) => (
                  <li key={c.categoryId} className="row">
                    <span aria-hidden="true">{catOf(c.categoryId).emoji}</span>
                    <span className="grow truncate">{catOf(c.categoryId).name}</span>
                    <span className="num mm-diff">+{money(c.diff)} a day</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="mm-empty">
          <p>
            Pick a mood when you write and log your spending. After a couple of weeks you&apos;ll see how they connect.
          </p>
          <ul className="mm-progress small">
            <li>
              <span aria-hidden="true">😞😕</span> Low-mood days: <strong className="num">{mm.groups.low.days}</strong> of {MIN_DAYS}
              {need.low === 0 && ' ✓'}
            </li>
            <li>
              <span aria-hidden="true">🙂😄</span> Good-mood days: <strong className="num">{mm.groups.good.days}</strong> of {MIN_DAYS}
              {need.good === 0 && ' ✓'}
            </li>
          </ul>
          {entries.length === 0 && (
            <button className="btn btn-sm" onClick={() => navigate('/entry/new')}>
              <PenLine size={16} aria-hidden="true" /> Write today&apos;s entry
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Why the money went: needed, planned, wanted or impulse.

type ReasonRange = '30' | 'all';

function ReasonsCard() {
  const { expenses } = useDiary();
  const money = useMoney();
  const today = todayStr();
  const [range, setRange] = useState<ReasonRange>('30');
  const r = useMemo(
    () => spendingReasons(expenses, range === '30' ? { from: addDays(today, -29), to: today } : { to: today }),
    [expenses, range, today],
  );
  const items = r.items
    .filter((i) => i.amount > 0)
    .map((i) => {
      const meta = REASONS.find((x) => x.key === i.key)!;
      return { key: i.key, label: meta.label, emoji: meta.key === 'unset' ? undefined : meta.emoji, value: i.amount };
    });
  const impulse = r.items.find((i) => i.key === 'impulse')!;

  return (
    <section className="card stack" aria-labelledby="reasons-title">
      <div className="card-head wrap">
        <h2 id="reasons-title">Why the money went</h2>
        <Segmented<ReasonRange>
          ariaLabel="Spending reasons range"
          value={range}
          onChange={setRange}
          options={[
            { value: '30', label: '30 days' },
            { value: 'all', label: 'All time' },
          ]}
        />
      </div>
      {r.reasonedShare === 0 ? (
        <p className="small muted">
          When you add an expense, say why you spent it: needed it, planned, wanted it or impulse. You&apos;ll see where
          your money really goes, and how much slips out on impulse.
        </p>
      ) : (
        <>
          {impulse.amount > 0 && (
            <p className="mm-findings-one">
              ⚡ Impulse buys: <strong className="num">{money(impulse.amount)}</strong> ({impulse.count}{' '}
              {impulse.count === 1 ? 'purchase' : 'purchases'})
            </p>
          )}
          <RankedBars label="Spending by reason" items={items} total={r.total} format={(v) => money(v)} />
        </>
      )}
    </section>
  );
}