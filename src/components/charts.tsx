import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { MOODS } from '../lib/defaults';
import { formatLong, toDateStr, todayStr } from '../lib/dates';
import type { Mood } from '../lib/types';
import '../styles/charts.css';

// ---------------------------------------------------------------------------
// Helpers

function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const width = Math.round(entries[0].contentRect.width);
      setW((prev) => (prev === width ? prev : width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** Round axis maximum and step, e.g. max 8,300 → top 10,000 step 2,500. */
export function niceScale(max: number, ticks = 4): { top: number; step: number } {
  if (max <= 0) return { top: 1, step: 1 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const res = raw / mag;
  const nice = res <= 1 ? 1 : res <= 2 ? 2 : res <= 2.5 ? 2.5 : res <= 5 ? 5 : 10;
  const step = nice * mag;
  return { top: Math.ceil(max / step) * step, step };
}

/** Column with a 4px rounded top and a square base. */
function columnPath(x: number, yTop: number, w: number, base: number, r = 4): string {
  const h = base - yTop;
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${base}V${yTop + rr}Q${x},${yTop} ${x + rr},${yTop}H${x + w - rr}Q${x + w},${yTop} ${x + w},${yTop + rr}V${base}Z`;
}

const pct = (value: number, total: number): string => {
  if (!total || !value) return '0%';
  const p = (value / total) * 100;
  return p < 1 ? '<1%' : `${Math.round(p)}%`;
};

// ---------------------------------------------------------------------------
// Column chart (one series over time)

export interface ColumnDatum {
  key: string;
  /** Short axis label, e.g. "Dec" */
  label: string;
  /** Full label for tooltip and table, e.g. "December 2026" */
  fullLabel: string;
  value: number;
}

export function ColumnChart({
  data,
  highlightKey,
  format,
  formatAxis,
  title,
  valueName = 'Spent',
  periodName = 'Month',
  height = 200,
}: {
  data: ColumnDatum[];
  highlightKey?: string;
  format: (v: number) => string;
  formatAxis?: (v: number) => string;
  title: string;
  valueName?: string;
  periodName?: string;
  height?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = useWidth(wrapRef);
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const max = Math.max(0, ...data.map((d) => d.value));
  const { top, step } = niceScale(max);
  const axisFmt = formatAxis ?? format;
  const ticks: number[] = [];
  if (max > 0) for (let t = 0; t <= top + step / 2; t += step) ticks.push(t);
  else ticks.push(0);
  const tickLabels = ticks.map((t) => axisFmt(t));

  const padL = Math.max(28, Math.max(...tickLabels.map((s) => s.length)) * 6.6 + 10);
  const padR = 8;
  const padT = 26;
  const padB = 26;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const base = padT + plotH;
  const n = data.length || 1;
  const band = plotW / n;
  const colW = Math.min(24, band * 0.62);
  const y = (v: number) => base - (v / top) * plotH;
  const every = band < 34 ? 2 : 1;
  const showLabel = (i: number) => i % every === (n - 1) % every;

  const act = active !== null ? data[active] : null;
  const actX = active !== null ? padL + active * band + band / 2 : 0;

  return (
    <figure className="chart" aria-label={title}>
      {!showTable ? (
        <div
          className="chart-wrap"
          ref={wrapRef}
          style={{ height }}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
        >
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={title}>
              {ticks.map((t, i) => (
                <g key={t}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={y(t)}
                    y2={y(t)}
                    stroke={t === 0 ? 'var(--chart-axis)' : 'var(--chart-grid)'}
                    strokeWidth={1}
                    shapeRendering="crispEdges"
                  />
                  <text x={padL - 8} y={y(t)} className="chart-tick" textAnchor="end" dominantBaseline="middle">
                    {tickLabels[i]}
                  </text>
                </g>
              ))}
              {active !== null && (
                <rect x={padL + active * band + 2} y={padT - 4} width={Math.max(0, band - 4)} height={plotH + 4} rx={6} className="chart-hover-band" />
              )}
              {data.map((d, i) => {
                const x = padL + i * band + (band - colW) / 2;
                const yTop = d.value > 0 ? Math.min(y(d.value), base - 2) : base;
                const hi = d.key === highlightKey;
                return (
                  <g key={d.key}>
                    <path d={columnPath(x, yTop, colW, base)} fill={hi ? 'var(--chart)' : 'var(--chart-muted)'} />
                    {hi && d.value > 0 && active === null && (
                      <text x={x + colW / 2} y={yTop - 7} textAnchor="middle" className="chart-value">
                        {axisFmt(d.value)}
                      </text>
                    )}
                    {showLabel(i) && (
                      <text x={padL + i * band + band / 2} y={base + 17} textAnchor="middle" className={'chart-xlabel' + (hi ? ' strong' : '')}>
                        {d.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {data.map((d, i) => (
                <rect
                  key={'hit-' + d.key}
                  x={padL + i * band}
                  y={0}
                  width={band}
                  height={height}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`${d.fullLabel}: ${format(d.value)}`}
                  className="chart-hit"
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(i)}
                  onClick={() => setActive((a) => (a === i ? null : i))}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                />
              ))}
            </svg>
          )}
          {act && width > 0 && (
            <div
              className="chart-tip"
              style={{
                left: Math.min(Math.max(actX, 70), width - 70),
                top: Math.max(4, Math.min(y(act.value), base) - 10),
              }}
            >
              <strong>{act.fullLabel}</strong>
              <span>
                {valueName}: {format(act.value)}
              </span>
            </div>
          )}
        </div>
      ) : (
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">{periodName}</th>
              <th scope="col" className="num-col">
                {valueName}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.key} className={d.key === highlightKey ? 'strong' : ''}>
                <td>{d.fullLabel}</td>
                <td className="num-col num">{format(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="chart-foot">
        <button className="btn btn-ghost btn-sm" onClick={() => setShowTable((s) => !s)} aria-pressed={showTable}>
          {showTable ? 'Show chart' : 'Show table'}
        </button>
      </div>
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Ranked horizontal bars (part-to-whole, one hue)

export interface RankedItem {
  key: string;
  label: string;
  emoji?: string;
  value: number;
}

export function RankedBars({
  items,
  total,
  format,
  onSelect,
  selectedKey,
  limit,
  label,
}: {
  items: RankedItem[];
  total: number;
  format: (v: number) => string;
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
  limit?: number;
  label: string;
}) {
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => [...items].sort((a, b) => b.value - a.value), [items]);
  const max = Math.max(1, ...sorted.map((i) => i.value));
  const shown = limit && !all ? sorted.slice(0, limit) : sorted;

  return (
    <div className="ranked" role="list" aria-label={label}>
      {shown.map((it) => {
        const inner: ReactNode = (
          <>
            <span className="ranked-top">
              {it.emoji && (
                <span className="ranked-emoji" aria-hidden="true">
                  {it.emoji}
                </span>
              )}
              <span className="ranked-name truncate">{it.label}</span>
              <span className="ranked-pct">{pct(it.value, total)}</span>
              <span className="ranked-amt num">{format(it.value)}</span>
            </span>
            <span className="ranked-track" aria-hidden="true">
              <span className="ranked-bar" style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%` }} />
            </span>
          </>
        );
        return (
          <div role="listitem" key={it.key}>
            {onSelect ? (
              <button
                className={'ranked-row' + (selectedKey === it.key ? ' selected' : '')}
                onClick={() => onSelect(it.key)}
                aria-pressed={selectedKey === it.key}
              >
                {inner}
              </button>
            ) : (
              <div className="ranked-row">{inner}</div>
            )}
          </div>
        );
      })}
      {limit && sorted.length > limit && (
        <button className="btn btn-ghost btn-sm ranked-more" onClick={() => setAll((a) => !a)}>
          {all ? 'Show less' : `Show all (${sorted.length})`}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Budget meter

export function BudgetMeter({
  label,
  spent,
  budget,
  format,
}: {
  label: ReactNode;
  spent: number;
  budget: number;
  format: (v: number) => string;
}) {
  const ratio = budget > 0 ? spent / budget : 0;
  const state = ratio > 1 ? 'over' : ratio >= 0.8 ? 'warn' : 'ok';
  const left = budget - spent;
  return (
    <div className="budget">
      <div className="budget-head">
        <span className="budget-label">{label}</span>
        <span className="small muted num">
          {format(spent)} of {format(budget)}
        </span>
      </div>
      <div
        className={'meter' + (state === 'ok' ? '' : ' ' + state)}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={Math.min(spent, budget)}
        aria-label={typeof label === 'string' ? label : 'Budget'}
      >
        <span style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <div className={'budget-status small' + (state === 'over' ? ' danger-text' : '')}>
        {state === 'over' && (
          <>
            <AlertCircle size={15} aria-hidden="true" /> Over budget by {format(-left)}
          </>
        )}
        {state === 'warn' && (
          <>
            <AlertTriangle size={15} aria-hidden="true" className="warn-icon" /> Almost at budget · {format(left)} left
          </>
        )}
        {state === 'ok' && <span className="muted">{format(left)} left</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mood distribution

export function MoodBars({ counts, total }: { counts: Record<Mood, number>; total: number }) {
  const max = Math.max(1, ...Object.values(counts));
  return (
    <div className="mood-bars" role="list" aria-label="Mood distribution">
      {[...MOODS].reverse().map((m) => (
        <div className="mood-bar-row" role="listitem" key={m.value} data-mood={m.value}>
          <span className="mood-bar-name">
            <span aria-hidden="true">{m.emoji}</span> {m.label}
          </span>
          <span className="mood-bar-track" aria-hidden="true">
            {counts[m.value] > 0 && (
              <span
                className="mood-bar-fill"
                style={{ width: `${Math.max(2, (counts[m.value] / max) * 100)}%`, background: `var(--mood-${m.value})` }}
              />
            )}
          </span>
          <span className="mood-bar-count num" aria-label={`${counts[m.value]} of ${total}`}>
            {counts[m.value]}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Year in pixels: 12 month columns × 31 day rows, each day coloured by mood.

const MONTH_INITIALS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat(undefined, { month: 'narrow' }).format(new Date(2024, i, 15)),
);

export function YearPixels({
  year,
  moods,
  onDayClick,
}: {
  year: number;
  moods: Map<string, Mood>;
  onDayClick?: (date: string) => void;
}) {
  const [active, setActive] = useState<string | null>(null);
  const today = todayStr();
  const counts = useMemo(() => {
    let n = 0;
    for (const d of moods.keys()) if (d.startsWith(String(year))) n++;
    return n;
  }, [moods, year]);

  const cells: ReactNode[] = [];
  cells.push(<span key="corner" />);
  for (let m = 0; m < 12; m++) {
    cells.push(
      <span key={'h' + m} className="px-head" aria-hidden="true">
        {MONTH_INITIALS[m]}
      </span>,
    );
  }
  for (let day = 1; day <= 31; day++) {
    cells.push(
      <span key={'r' + day} className="px-day" aria-hidden="true">
        {day === 1 || day % 5 === 0 ? day : ''}
      </span>,
    );
    for (let m = 0; m < 12; m++) {
      const last = new Date(year, m + 1, 0).getDate();
      if (day > last) {
        cells.push(<span key={`${m}-${day}`} className="px px-none" />);
        continue;
      }
      const date = toDateStr(new Date(year, m, day, 12));
      const mood = moods.get(date);
      const future = date > today;
      cells.push(
        <span
          key={date}
          className={'px' + (future ? ' px-future' : '') + (active === date ? ' px-active' : '')}
          style={mood ? { background: `var(--mood-${mood})` } : undefined}
          onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(date)}
          onClick={() => setActive((a) => (a === date ? null : date))}
        />,
      );
    }
  }

  const activeMood = active ? moods.get(active) : undefined;
  const moodInfo = activeMood ? MOODS.find((m) => m.value === activeMood) : null;

  return (
    <figure className="pixels-fig" aria-label={`Year in pixels ${year}`}>
      <div className="pixels-info small" aria-live="polite">
        {active ? (
          <>
            <strong>{formatLong(active)}</strong>
            {' · '}
            {moodInfo ? (
              <span>
                {moodInfo.emoji} {moodInfo.label}
              </span>
            ) : (
              <span className="muted">No mood recorded</span>
            )}
            {moodInfo && onDayClick && (
              <button className="card-link pixels-open" onClick={() => onDayClick(active)}>
                Open entry
              </button>
            )}
          </>
        ) : (
          <span className="muted">
            {counts ? `${counts} day${counts === 1 ? '' : 's'} with a mood in ${year}. Tap a day for details.` : `No moods recorded in ${year} yet.`}
          </span>
        )}
      </div>
      <div className="pixels" role="img" aria-label={`Mood for each day of ${year}`} onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}>
        {cells}
      </div>
      <div className="pixels-legend small">
        {MOODS.map((m) => (
          <span key={m.value} className="legend-item">
            <span className="legend-swatch" style={{ background: `var(--mood-${m.value})` }} />
            <span aria-hidden="true">{m.emoji}</span> {m.label}
          </span>
        ))}
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--mood-empty)' }} />
          No entry
        </span>
      </div>
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Value bars: a few fixed-order rows (not ranked), one hue, value written beside each bar.

export interface ValueBarItem {
  key: string;
  label: ReactNode;
  /** Plain-text label for screen readers and tooltips */
  text: string;
  value: number;
  sub?: string;
}

export function ValueBars({
  items,
  format,
  label,
}: {
  items: ValueBarItem[];
  format: (v: number) => string;
  label: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="vbars" role="list" aria-label={label}>
      {items.map((it) => {
        const desc = `${it.text}: ${format(it.value)}${it.sub ? ` (${it.sub})` : ''}`;
        return (
          <div className="vbar-row" role="listitem" key={it.key} title={desc} aria-label={desc}>
            <span className="vbar-top">
              <span className="vbar-name">{it.label}</span>
              <span className="vbar-amt num">{format(it.value)}</span>
            </span>
            <span className="vbar-track" aria-hidden="true">
              {it.value > 0 && <span className="vbar-fill" style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%` }} />}
            </span>
            {it.sub && <span className="vbar-sub small faint">{it.sub}</span>}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mood strip: one cell per day, coloured by mood, always with emoji + label for meaning.

export function MoodStrip({
  days,
  dayLabel,
  onDayClick,
}: {
  days: { date: string; mood: Mood | null }[];
  dayLabel: (date: string) => string;
  onDayClick?: (date: string) => void;
}) {
  return (
    <div className="mood-strip" role="list" aria-label="Mood each day">
      {days.map((d) => {
        const m = d.mood ? MOODS.find((x) => x.value === d.mood) : null;
        const desc = `${formatLong(d.date)}: ${m ? m.label : 'no mood recorded'}`;
        const cell = (
          <>
            <span className="ms-day small">{dayLabel(d.date)}</span>
            <span
              className={'ms-cell' + (m ? '' : ' ms-empty')}
              style={m ? { background: `var(--mood-${m.value})` } : undefined}
              aria-hidden="true"
            >
              {m ? m.emoji : '–'}
            </span>
            <span className="ms-label small">{m ? m.label : ' '}</span>
          </>
        );
        return (
          <div role="listitem" key={d.date} className="ms-item" title={desc} aria-label={desc}>
            {onDayClick && m ? (
              <button className="ms-btn" onClick={() => onDayClick(d.date)}>
                {cell}
              </button>
            ) : (
              <span className="ms-btn">{cell}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stat tile

export function StatTile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub small muted">{sub}</span>}
    </div>
  );
}
