import { useMemo, useState, type MouseEvent } from 'react';
import { CheckSquare, Pin, Search as SearchIcon, Square, StickyNote, X } from 'lucide-react';
import { EmptyState, Fab, TopBar } from '../components/ui';
import { timeAgo } from '../lib/dates';
import { navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import type { Note } from '../lib/types';
import '../styles/notes.css';

function noteMatches(n: Note, terms: string[]): boolean {
  if (!terms.length) return true;
  const hay = [n.title, n.body, ...(n.checklist?.map((c) => c.text) ?? [])].join('\n').toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function open(e: MouseEvent, path: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  navigate(path);
}

function NoteCard({ note }: { note: Note }) {
  const items = note.checklist ?? [];
  const shown = [...items.filter((i) => !i.done), ...items.filter((i) => i.done)].slice(0, 6);
  const hidden = items.length - shown.length;
  const empty = !note.title.trim() && !note.body.trim() && !items.some((i) => i.text.trim());
  return (
    <a
      href={'#/note/' + note.id}
      className="note-card"
      data-color={note.color}
      onClick={(e) => open(e, '/note/' + note.id)}
      aria-label={note.title || 'Untitled note'}
    >
      {note.pinned && <Pin size={15} className="note-pin" aria-label="Pinned" />}
      {note.title.trim() && <h3>{note.title}</h3>}
      {note.checklist ? (
        <ul className="note-check-preview">
          {shown.map((i) => (
            <li key={i.id} className={i.done ? 'done' : ''}>
              {i.done ? <CheckSquare size={15} aria-hidden="true" /> : <Square size={15} aria-hidden="true" />}
              <span>{i.text || ' '}</span>
            </li>
          ))}
          {hidden > 0 && <li className="note-more">+{hidden} more</li>}
        </ul>
      ) : (
        note.body.trim() && <p className="note-preview">{note.body.slice(0, 600)}</p>
      )}
      {empty && <p className="note-preview faint">Empty note</p>}
      <span className="note-time">{timeAgo(note.updatedAt)}</span>
    </a>
  );
}

export default function Notes() {
  const { notes } = useDiary();
  const [q, setQ] = useState('');
  const terms = useMemo(() => q.toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const filtered = useMemo(() => notes.filter((n) => noteMatches(n, terms)), [notes, terms]);
  const pinned = filtered.filter((n) => n.pinned);
  const others = filtered.filter((n) => !n.pinned);

  return (
    <div className="screen">
      <TopBar title="Notes" subtitle={notes.length ? `${notes.length} note${notes.length === 1 ? '' : 's'}` : undefined} />
      <div className="content">
        {notes.length === 0 ? (
          <EmptyState
            icon={<StickyNote size={30} />}
            title="No notes yet"
            text="Shopping lists, ideas, to-dos, anything. Everything stays encrypted on this device."
            action={
              <button className="btn btn-primary" onClick={() => navigate('/note/new')}>
                Create a note
              </button>
            }
          />
        ) : (
          <>
            <div className="notes-search">
              <SearchIcon size={18} aria-hidden="true" />
              <input
                className="input"
                type="search"
                aria-label="Search notes"
                placeholder="Search notes"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              {q && (
                <button className="icon-btn notes-search-clear" aria-label="Clear search" onClick={() => setQ('')}>
                  <X size={18} />
                </button>
              )}
            </div>

            {filtered.length === 0 && (
              <EmptyState icon={<SearchIcon size={28} />} title="No notes match" text={`Nothing found for “${q}”.`} />
            )}

            {pinned.length > 0 && (
              <section aria-label="Pinned notes">
                <h2 className="section-title">Pinned</h2>
                <div className="notes-grid">
                  {pinned.map((n) => (
                    <NoteCard key={n.id} note={n} />
                  ))}
                </div>
              </section>
            )}
            {others.length > 0 && (
              <section aria-label="Other notes">
                {pinned.length > 0 && <h2 className="section-title">Others</h2>}
                <div className="notes-grid">
                  {others.map((n) => (
                    <NoteCard key={n.id} note={n} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
      <Fab label="New note" onClick={() => navigate('/note/new')} />
    </div>
  );
}
