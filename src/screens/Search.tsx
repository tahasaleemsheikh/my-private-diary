import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BookOpen, Search as SearchIcon, StickyNote, Wallet, X } from 'lucide-react';
import { EmptyState, Segmented, TopBar, useMoney } from '../components/ui';
import { friendlyDate } from '../lib/dates';
import { reasonOf } from '../lib/reasons';
import { navigate } from '../lib/router';
import { searchAll, type HitKind, type SearchHit } from '../lib/search';
import { useDiary } from '../lib/store';
import '../styles/money.css';
import '../styles/search.css';

type Filter = 'all' | HitKind;

const GROUPS: { kind: HitKind; label: string; icon: ReactNode; path: string }[] = [
  { kind: 'entry', label: 'Diary', icon: <BookOpen size={19} />, path: '/entry/' },
  { kind: 'note', label: 'Notes', icon: <StickyNote size={19} />, path: '/note/' },
  { kind: 'expense', label: 'Money', icon: <Wallet size={19} />, path: '/expense/' },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length || !text) return <>{text}</>;
  const re = new RegExp('(' + terms.map(escapeRe).join('|') + ')', 'gi');
  return (
    <>
      {text.split(re).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>))}
    </>
  );
}

export default function Search({ query }: { query: URLSearchParams }) {
  const { entries, notes, expenses, settings, get } = useDiary();
  const money = useMoney();
  const [q, setQ] = useState(() => query.get('q') ?? '');
  const [filter, setFilter] = useState<Filter>('all');

  // Keep the search in the address so Back returns to the same results. Nothing is saved.
  useEffect(() => {
    const t = setTimeout(() => {
      const next = '/search' + (q.trim() ? '?q=' + encodeURIComponent(q.trim()) : '');
      if (location.hash !== '#' + next) navigate(next, { replace: true });
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const terms = useMemo(
    () =>
      q
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.replace(/^#/, ''))
        .filter(Boolean),
    [q],
  );

  const hits = useMemo(
    () => searchAll(q, { entries, notes, expenses, categories: settings.categories, currency: settings.currency }),
    [q, entries, notes, expenses, settings.categories, settings.currency],
  );

  const counts = useMemo(() => {
    const c: Record<HitKind, number> = { entry: 0, note: 0, expense: 0 };
    for (const h of hits) c[h.kind]++;
    return c;
  }, [hits]);

  const visibleGroups = GROUPS.filter((g) => (filter === 'all' || filter === g.kind) && counts[g.kind] > 0);

  const renderHit = (h: SearchHit, path: string, icon: ReactNode) => {
    const rec = h.kind === 'expense' ? get(h.id) : undefined;
    const amount =
      rec && rec.kind === 'expense' ? (rec.type === 'income' ? '+' : '−') + money(rec.amount) : null;
    const why = rec && rec.kind === 'expense' && rec.type === 'expense' ? reasonOf(rec.reason) : undefined;
    return (
      <button key={h.kind + h.id} className="list-row search-hit" onClick={() => navigate(path + h.id)}>
        <span className="list-icon" aria-hidden="true">
          {icon}
        </span>
        <span className="grow">
          <span className="search-hit-title truncate block">
            <Highlight text={h.title} terms={terms} />
            {why && (
              <span className="tx-reason" role="img" aria-label={'Why: ' + why.label} title={why.label}>
                {why.emoji}
              </span>
            )}
          </span>
          {h.snippet && (
            <span className="search-hit-snippet block">
              <Highlight text={h.snippet} terms={terms} />
            </span>
          )}
        </span>
        <span className="search-hit-meta">
          {amount && <span className={'num block' + (rec?.kind === 'expense' && rec.type === 'income' ? ' good' : '')}>{amount}</span>}
          <span className="tiny faint nowrap">{friendlyDate(h.date)}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="screen">
      <TopBar title="Search" back="/" />
      <div className="content">
        <div className="search-box">
          <SearchIcon size={20} aria-hidden="true" />
          <input
            className="input search-input"
            type="search"
            enterKeyHint="search"
            aria-label="Search everything"
            placeholder="Search diary, notes and money"
            value={q}
            autoFocus
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button className="icon-btn search-clear" aria-label="Clear search" onClick={() => setQ('')}>
              <X size={18} />
            </button>
          )}
        </div>

        {q.trim() && (
          <div className="search-filters">
            <Segmented<Filter>
              ariaLabel="Show results from"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All ${hits.length || ''}`.trim() },
                { value: 'entry', label: 'Diary' },
                { value: 'note', label: 'Notes' },
                { value: 'expense', label: 'Money' },
              ]}
            />
          </div>
        )}

        {!q.trim() ? (
          <EmptyState
            icon={<SearchIcon size={28} />}
            title="Search your diary"
            text="Try a word, #tag or amount"
          />
        ) : visibleGroups.length === 0 ? (
          <EmptyState
            icon={<SearchIcon size={28} />}
            title="No results"
            text={`Nothing found for “${q.trim()}”${filter !== 'all' ? ' here. Try “All”.' : '.'}`}
          />
        ) : (
          <div className="stack-lg">
            {visibleGroups.map((g) => (
              <section key={g.kind} aria-label={g.label}>
                <h2 className="section-title">
                  {g.label} · {counts[g.kind]}
                </h2>
                <div className="list">
                  {hits.filter((h) => h.kind === g.kind).map((h) => renderHit(h, g.path, g.icon))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
