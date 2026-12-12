import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Photo, TopBar, moodOf } from '../components/ui';
import { entryTitle } from '../components/diary/EntryCard';
import { formatLong, formatMedium, monthOf, todayStr } from '../lib/dates';
import { formatPlace, formatWeather } from '../lib/geo';
import { useDiary } from '../lib/store';
import '../styles/diary.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function PrintView({ query }: { query: URLSearchParams }) {
  const { entries, journals, settings } = useDiary();
  const today = todayStr();
  const qFrom = query.get('from');
  const qTo = query.get('to');
  const qJournal = query.get('journal');

  const [from, setFrom] = useState(qFrom && DATE_RE.test(qFrom) ? qFrom : monthOf(today) + '-01');
  const [to, setTo] = useState(qTo && DATE_RE.test(qTo) ? qTo : today);
  const [journalId, setJournalId] = useState(qJournal && journals.some((j) => j.id === qJournal) ? qJournal : '');
  const [photos, setPhotos] = useState(true);

  const list = useMemo(
    () =>
      entries
        .filter((e) => e.date >= from && e.date <= to && (!journalId || e.journalId === journalId))
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    [entries, from, to, journalId],
  );

  const journal = journals.find((j) => j.id === journalId);
  const docTitle = journal ? journal.name : settings.name.trim() ? `${settings.name.trim()}'s diary` : 'My diary';

  return (
    <div className="screen print-screen">
      <TopBar title="Print / PDF" back="/journal" />
      <div className="content">
        <div className="card print-toolbar no-print">
          <div className="print-fields">
            <label className="field">
              <span className="field-label">From</span>
              <input className="input" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">To</span>
              <input className="input" type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
            </label>
            {journals.length > 1 && (
              <label className="field">
                <span className="field-label">Journal</span>
                <select className="select" value={journalId} onChange={(e) => setJournalId(e.target.value)}>
                  <option value="">All journals</option>
                  {journals.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} /> Include photos
          </label>
          <div className="row between" style={{ flexWrap: 'wrap' }}>
            <span className="small muted">
              {list.length} {list.length === 1 ? 'entry' : 'entries'}. In the print window choose “Save as PDF”.
            </span>
            <button className="btn btn-primary" onClick={() => window.print()} disabled={!list.length}>
              <Printer size={18} aria-hidden="true" /> Print / Save as PDF
            </button>
          </div>
        </div>

        <article className="print-doc">
          <header className="print-cover">
            <h1>{docTitle}</h1>
            <p>
              {formatMedium(from)} – {formatMedium(to)} · {list.length} {list.length === 1 ? 'entry' : 'entries'}
            </p>
          </header>
          {list.length === 0 && <p className="center muted">No entries in this period.</p>}
          {list.map((e) => {
            const mood = moodOf(e.mood);
            const meta = [
              `${formatLong(e.date)} · ${e.time}`,
              mood ? `${mood.emoji} ${mood.label}` : null,
              e.place ? '📍 ' + formatPlace(e.place) : null,
              e.weather ? `${formatWeather(e.weather)} ${e.weather.label}` : null,
              e.audio?.length ? `🎙 ${e.audio.length === 1 ? '1 voice note' : `${e.audio.length} voice notes`}` : null,
              e.tags.length ? e.tags.map((t) => '#' + t).join(' ') : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <section key={e.id} className="print-entry">
                <h2>{entryTitle(e)}</h2>
                <p className="print-meta">{meta}</p>
                {e.body.trim() && <div className="print-body">{e.body}</div>}
                {photos && e.photos.length > 0 && (
                  <div className="print-photos">
                    {e.photos.map((p) => (
                      <Photo key={p.id} id={p.id} full className="print-photo" alt="" />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </article>
      </div>
    </div>
  );
}
