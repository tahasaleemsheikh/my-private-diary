import { useMemo, useState } from 'react';
import { BookOpen, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, List, Mic, PenLine, Printer, Search, Star } from 'lucide-react';
import { EmptyState, Fab, TopBar } from '../components/ui';
import { CalendarMonth } from '../components/diary/CalendarMonth';
import { EntryCard } from '../components/diary/EntryCard';
import { FilterChip } from '../components/diary/FilterChip';
import { linkTo } from '../components/diary/nav';
import { addMonths, formatLong, formatMonth, monthOf, todayStr } from '../lib/dates';
import { MOODS } from '../lib/defaults';
import { navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import { dailyMood, topTags } from '../lib/stats';
import type { Entry } from '../lib/types';
import '../styles/diary.css';

const PAGE = 60;

export default function Journal({ query }: { query: URLSearchParams }) {
  const { entries, journals, settings } = useDiary();
  const today = todayStr();

  const view = query.get('view') === 'calendar' ? 'calendar' : 'list';
  const journalId = journals.some((j) => j.id === query.get('journal')) ? query.get('journal')! : '';
  const tag = query.get('tag') ?? '';
  const fav = query.get('fav') === '1';
  const voice = query.get('voice') === '1';
  const moodQ = Number(query.get('mood')) || 0;
  const qMonth = query.get('month');
  const month = qMonth && /^\d{4}-\d{2}$/.test(qMonth) ? qMonth : monthOf(today);
  const qDay = query.get('day');
  const selected = qDay && qDay.startsWith(month) ? qDay : monthOf(today) === month ? today : '';

  const [limit, setLimit] = useState(PAGE);

  const setQuery = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(query);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') q.delete(k);
      else q.set(k, v);
    }
    const s = q.toString();
    navigate('/journal' + (s ? '?' + s : ''), { replace: true });
  };

  const filtered = useMemo(
    () =>
      entries.filter(
        (e) =>
          (!journalId || e.journalId === journalId) &&
          (!tag || e.tags.includes(tag)) &&
          (!fav || e.favorite) &&
          (!voice || !!e.audio?.length) &&
          (!moodQ || e.mood === moodQ),
      ),
    [entries, journalId, tag, fav, voice, moodQ],
  );

  const tags = useMemo(() => topTags(entries, 12), [entries]);
  const hasVoice = useMemo(() => entries.some((e) => e.audio?.length), [entries]);
  const anyFilter = !!(journalId || tag || fav || voice || moodQ);
  const journalName = (id: string) => (journals.length > 1 ? journals.find((j) => j.id === id)?.name : undefined);
  const journalParam = journalId ? `journal=${journalId}` : '';

  const newEntry = (date?: string) => {
    const params = [journalParam, date ? `date=${date}` : ''].filter(Boolean).join('&');
    navigate('/entry/new' + (params ? '?' + params : ''));
  };

  const header = (
    <TopBar
      title="Diary"
      subtitle={entries.length ? `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}` : undefined}
      actions={
        <>
          <button className="icon-btn" aria-label="Search" title="Search" onClick={() => navigate('/search')}>
            <Search size={21} />
          </button>
          <button
            className={'icon-btn' + (view === 'list' ? ' active' : '')}
            aria-label="List view"
            aria-pressed={view === 'list'}
            title="List view"
            onClick={() => setQuery({ view: null })}
          >
            <List size={21} />
          </button>
          <button
            className={'icon-btn' + (view === 'calendar' ? ' active' : '')}
            aria-label="Calendar view"
            aria-pressed={view === 'calendar'}
            title="Calendar view"
            onClick={() => setQuery({ view: 'calendar' })}
          >
            <CalendarDays size={21} />
          </button>
          <button
            className="icon-btn"
            aria-label="Print / PDF"
            title="Print / PDF"
            onClick={() => navigate('/print' + (journalParam ? '?' + journalParam : ''))}
          >
            <Printer size={21} />
          </button>
        </>
      }
    />
  );

  if (!entries.length) {
    return (
      <div className="screen">
        {header}
        <div className="content">
          <EmptyState
            icon={<BookOpen size={30} />}
            title="Your diary is empty"
            text="Write about your day, your thoughts, or anything on your mind. Everything is encrypted on this device."
            action={
              <button className="btn btn-primary" onClick={() => newEntry()}>
                <PenLine size={18} aria-hidden="true" /> Write your first entry
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const filters = (
    <div className="filter-row" role="toolbar" aria-label="Filters">
      {journals.length > 1 && (
        <>
          <FilterChip active={!journalId} onClick={() => setQuery({ journal: null })}>
            All journals
          </FilterChip>
          {journals.map((j) => (
            <FilterChip key={j.id} active={journalId === j.id} onClick={() => setQuery({ journal: journalId === j.id ? null : j.id })}>
              <span className="journal-dot" style={{ background: j.color }} aria-hidden="true" />
              {j.name}
            </FilterChip>
          ))}
          <span className="filter-sep" aria-hidden="true" />
        </>
      )}
      <FilterChip active={fav} onClick={() => setQuery({ fav: fav ? null : '1' })}>
        <Star size={14} aria-hidden="true" fill={fav ? 'currentColor' : 'none'} /> Favourites
      </FilterChip>
      {(hasVoice || voice) && (
        <FilterChip active={voice} onClick={() => setQuery({ voice: voice ? null : '1' })}>
          <Mic size={14} aria-hidden="true" /> Voice notes
        </FilterChip>
      )}
      {MOODS.map((m) => (
        <FilterChip
          key={m.value}
          active={moodQ === m.value}
          label={`Mood: ${m.label}`}
          onClick={() => setQuery({ mood: moodQ === m.value ? null : String(m.value) })}
        >
          <span className="chip-emoji">{m.emoji}</span>
        </FilterChip>
      ))}
      {tags.length > 0 && <span className="filter-sep" aria-hidden="true" />}
      {tag && !tags.some((t) => t.tag === tag) && (
        <FilterChip active onClick={() => setQuery({ tag: null })}>
          #{tag}
        </FilterChip>
      )}
      {tags.map((t) => (
        <FilterChip key={t.tag} active={tag === t.tag} onClick={() => setQuery({ tag: tag === t.tag ? null : t.tag })}>
          #{t.tag}
        </FilterChip>
      ))}
    </div>
  );

  return (
    <div className="screen">
      {header}
      <div className="content">
        {filters}
        {view === 'calendar' ? (
          <CalendarView
            entries={filtered}
            month={month}
            selected={selected}
            today={today}
            weekStartsOn={settings.weekStartsOn}
            journalName={journalName}
            onMonth={(m) => setQuery({ month: m === monthOf(today) ? null : m, day: null })}
            onSelect={(d) => setQuery({ day: d })}
            onWrite={newEntry}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search size={28} />}
            title="No entries match"
            text="Try removing a filter."
            action={
              anyFilter && (
                <button className="btn" onClick={() => setQuery({ journal: null, tag: null, fav: null, voice: null, mood: null })}>
                  Clear filters
                </button>
              )
            }
          />
        ) : (
          <EntryList entries={filtered.slice(0, limit)} journalName={journalName} />
        )}
        {view === 'list' && filtered.length > limit && (
          <div className="center" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => setLimit((n) => n + PAGE)}>
              Show more ({filtered.length - limit} left)
            </button>
          </div>
        )}
      </div>
      <Fab label="New entry" onClick={() => newEntry(view === 'calendar' && selected ? selected : undefined)} />
    </div>
  );
}

function EntryList({ entries, journalName }: { entries: Entry[]; journalName: (id: string) => string | undefined }) {
  const groups: { month: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const m = monthOf(e.date);
    const last = groups[groups.length - 1];
    if (last && last.month === m) last.items.push(e);
    else groups.push({ month: m, items: [e] });
  }
  return (
    <div className="entry-groups">
      {groups.map((g) => (
        <section key={g.month} aria-label={formatMonth(g.month)}>
          <div className="month-head">
            <h2>{formatMonth(g.month)}</h2>
            <span className="small faint">
              {g.items.length} {g.items.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>
          <div className="entry-list">
            {g.items.map((e) => (
              <EntryCard key={e.id} entry={e} journalName={journalName(e.journalId)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CalendarView({
  entries,
  month,
  selected,
  today,
  weekStartsOn,
  journalName,
  onMonth,
  onSelect,
  onWrite,
}: {
  entries: Entry[];
  month: string;
  selected: string;
  today: string;
  weekStartsOn: 0 | 1;
  journalName: (id: string) => string | undefined;
  onMonth: (m: string) => void;
  onSelect: (d: string) => void;
  onWrite: (date: string) => void;
}) {
  const moods = useMemo(() => dailyMood(entries), [entries]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) m.set(e.date, (m.get(e.date) ?? 0) + 1);
    return m;
  }, [entries]);
  const monthCount = entries.filter((e) => monthOf(e.date) === month).length;
  const dayEntries = selected ? entries.filter((e) => e.date === selected) : [];

  return (
    <>
      <div className="cal">
        <div className="cal-nav">
          <button className="icon-btn" aria-label="Previous month" onClick={() => onMonth(addMonths(month, -1))}>
            <ChevronLeft size={22} />
          </button>
          <div className="center grow">
            <h2>{formatMonth(month)}</h2>
            <div className="small muted">
              {monthCount} {monthCount === 1 ? 'entry' : 'entries'}
              {month !== monthOf(today) && (
                <>
                  {' Â· '}
                  <button className="link-btn" onClick={() => onMonth(monthOf(today))}>
                    Today
                  </button>
                </>
              )}
            </div>
          </div>
          <button className="icon-btn" aria-label="Next month" onClick={() => onMonth(addMonths(month, 1))}>
            <ChevronRight size={22} />
          </button>
        </div>
        <CalendarMonth
          month={month}
          weekStartsOn={weekStartsOn}
          moods={moods}
          counts={counts}
          selected={selected}
          today={today}
          onSelect={onSelect}
        />
        <div className="cal-legend" aria-label="Mood colours">
          {MOODS.map((m) => (
            <span key={m.value} className="cal-legend-item">
              <span className="mood-dot" data-mood={m.value} aria-hidden="true" /> {m.label}
            </span>
          ))}
        </div>
      </div>

      {selected && (
        <section className="day-section" aria-label={formatLong(selected)}>
          <h2 className="day-title">{formatLong(selected)}</h2>
          {dayEntries.length ? (
            <div className="entry-list">
              {dayEntries.map((e) => (
                <EntryCard key={e.id} entry={e} journalName={journalName(e.journalId)} />
              ))}
            </div>
          ) : (
            <p className="muted small">Nothing written on this day.</p>
          )}
          <div className="row-wrap">
            <button className="btn" onClick={() => onWrite(selected)}>
              <PenLine size={17} aria-hidden="true" /> Write for this day
            </button>
            <a className="btn" {...linkTo('/day/' + selected)}>
              <CalendarRange size={17} aria-hidden="true" /> Whole day: diary, money, notes
            </a>
          </div>
        </section>
      )}
    </>
  );
}
