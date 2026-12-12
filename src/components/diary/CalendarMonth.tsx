import { formatLong, monthGrid, weekdayNames } from '../../lib/dates';
import { MOODS } from '../../lib/defaults';
import type { Mood } from '../../lib/types';

export function CalendarMonth({
  month,
  weekStartsOn,
  moods,
  counts,
  selected,
  today,
  onSelect,
}: {
  month: string;
  weekStartsOn: 0 | 1;
  moods: Map<string, Mood>;
  counts: Map<string, number>;
  selected: string;
  today: string;
  onSelect: (date: string) => void;
}) {
  const cells = monthGrid(month, weekStartsOn);
  return (
    <div className="cal-wrap">
      <div className="cal-head" aria-hidden="true">
        {weekdayNames(weekStartsOn).map((n) => (
          <div key={n} className="cal-wd">
            {n}
          </div>
        ))}
      </div>
      <div className="cal-grid">
        {cells.map((d, i) => {
          if (!d) return <div key={'pad' + i} className="cal-pad" />;
          const count = counts.get(d) ?? 0;
          const mood = moods.get(d);
          const moodLabel = mood ? MOODS.find((m) => m.value === mood)?.label : null;
          const label =
            formatLong(d) +
            (count ? `, ${count} ${count === 1 ? 'entry' : 'entries'}` : '') +
            (moodLabel ? `, mood ${moodLabel}` : '');
          const cls = ['cal-day', d === today && 'today', d === selected && 'selected', d > today && 'future']
            .filter(Boolean)
            .join(' ');
          return (
            <button key={d} className={cls} aria-label={label} aria-pressed={d === selected} onClick={() => onSelect(d)}>
              <span className="cal-num">{Number(d.slice(8))}</span>
              {count > 0 ? (
                mood ? (
                  <span className="mood-dot" data-mood={mood} aria-hidden="true" />
                ) : (
                  <span className="cal-dot" aria-hidden="true" />
                )
              ) : (
                <span className="cal-dot-space" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
