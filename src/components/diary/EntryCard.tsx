import { Image as ImageIcon, Star } from 'lucide-react';
import { Photo, moodOf } from '../ui';
import { parseDate, weekdayShort } from '../../lib/dates';
import type { Entry } from '../../lib/types';
import { linkTo } from './nav';

export function entryTitle(e: Entry): string {
  if (e.title.trim()) return e.title.trim();
  const first = e.body.trim().split('\n')[0]?.trim();
  return first ? first.slice(0, 90) : 'Untitled';
}

export function entryPreview(e: Entry, max = 220): string {
  const body = e.title.trim() ? e.body : e.body.trim().split('\n').slice(1).join(' ');
  return body.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function EntryCard({ entry, journalName, label }: { entry: Entry; journalName?: string; label?: string }) {
  const mood = moodOf(entry.mood);
  const preview = entryPreview(entry);
  const photo = entry.photos[0];
  return (
    <a {...linkTo('/entry/' + entry.id)} className="entry-card">
      <div className="entry-date" aria-hidden="true">
        <span className="entry-day">{parseDate(entry.date).getDate()}</span>
        <span className="entry-wd">{weekdayShort(entry.date)}</span>
      </div>
      <div className="entry-main">
        {label && <div className="entry-label">{label}</div>}
        <div className="entry-title-row">
          <h3 className="entry-title">{entryTitle(entry)}</h3>
          {entry.favorite && <Star size={16} className="entry-fav" fill="currentColor" aria-label="Favourite" />}
        </div>
        {preview && <p className="entry-preview">{preview}</p>}
        <div className="entry-meta">
          {mood && (
            <span className="entry-mood" title={mood.label}>
              {mood.emoji}
              <span className="sr-only">{mood.label}</span>
            </span>
          )}
          <span>{entry.time}</span>
          {journalName && <span>{journalName}</span>}
          {entry.photos.length > 1 && (
            <span className="entry-photos">
              <ImageIcon size={13} aria-hidden="true" /> {entry.photos.length}
            </span>
          )}
          {entry.tags.slice(0, 3).map((t) => (
            <span key={t} className="entry-tag">
              #{t}
            </span>
          ))}
          {entry.tags.length > 3 && <span>+{entry.tags.length - 3}</span>}
        </div>
      </div>
      {photo && <Photo id={photo.id} className="entry-thumb" />}
    </a>
  );
}
