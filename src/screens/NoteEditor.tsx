import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type TextareaHTMLAttributes } from 'react';
import { ChevronDown, ChevronRight, ListChecks, Palette, Pin, Plus, StickyNote, Trash2, X } from 'lucide-react';
import { EmptyState, SavedBadge, TopBar, useAutosave, useToast } from '../components/ui';
import { timeAgo } from '../lib/dates';
import { newId } from '../lib/defaults';
import { goBack } from '../lib/router';
import { useDiary } from '../lib/store';
import type { ChecklistItem, Note, NoteColor } from '../lib/types';
import '../styles/notes.css';

const COLORS: { value: NoteColor; label: string }[] = [
  { value: 'default', label: 'Default' },
  { value: 'yellow', label: 'Yellow' },
  { value: 'green', label: 'Green' },
  { value: 'blue', label: 'Blue' },
  { value: 'pink', label: 'Pink' },
  { value: 'purple', label: 'Purple' },
];

type Draft = Pick<Note, 'title' | 'body' | 'pinned' | 'color' | 'checklist'>;

const hasContent = (d: Draft) =>
  !!(d.title.trim() || d.body.trim() || d.checklist?.some((i) => i.text.trim()));

function AutoGrowTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [props.value]);
  return <textarea ref={ref} rows={8} {...props} />;
}

export default function NoteEditor({ id }: { id: string | null }) {
  const { get } = useDiary();
  const rec = id ? get(id) : undefined;
  if (id && (!rec || rec.kind !== 'note')) {
    return (
      <div className="screen">
        <TopBar title="Note" back="/notes" />
        <div className="content">
          <EmptyState icon={<StickyNote size={30} />} title="Note not found" text="It may have been deleted for good." />
        </div>
      </div>
    );
  }
  return <Editor note={rec as Note | undefined} />;
}

function Editor({ note }: { note: Note | undefined }) {
  const { get, save, moveToTrash, restoreFromTrash } = useDiary();
  const toast = useToast();
  const [noteId] = useState(() => note?.id ?? newId('n_'));
  const exists = useRef(!!note);
  const deleted = useRef(false);
  const [draft, setDraft] = useState<Draft>(() =>
    note
      ? { title: note.title, body: note.body, pinned: note.pinned, color: note.color, checklist: note.checklist }
      : { title: '', body: '', pinned: false, color: 'default', checklist: null },
  );
  const [showColors, setShowColors] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [newItem, setNewItem] = useState('');
  const addRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef(new Map<string, HTMLInputElement>());

  const { state, flush } = useAutosave(draft, async (d) => {
    if (deleted.current) return;
    if (!exists.current && !hasContent(d)) return;
    const base = get(noteId) as Note | undefined;
    const now = Date.now();
    const next: Note = base
      ? { ...base, ...d }
      : { id: noteId, kind: 'note', createdAt: now, updatedAt: now, deletedAt: null, ...d };
    await save(next);
    if (!exists.current) {
      exists.current = true;
      // Give the page its real address without reloading the editor.
      history.replaceState(history.state, '', '#/note/' + noteId);
    }
  });

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const items = draft.checklist ?? [];
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const current = get(noteId) as Note | undefined;

  function toggleChecklist() {
    setDraft((d) => {
      if (d.checklist) {
        return { ...d, body: d.checklist.map((i) => i.text).filter((t) => t.trim()).join('\n'), checklist: null };
      }
      const lines = d.body
        .split('\n')
        .map((l) => l.replace(/^\s*([-*•]|\[[ xX]?\])\s*/, '').trim())
        .filter(Boolean);
      return { ...d, body: '', checklist: lines.map((text) => ({ id: newId('c'), text, done: false })) };
    });
  }

  const setItems = (fn: (xs: ChecklistItem[]) => ChecklistItem[]) =>
    setDraft((d) => ({ ...d, checklist: fn(d.checklist ?? []) }));

  function addItem() {
    const text = newItem.trim();
    if (!text) return;
    setItems((xs) => [...xs, { id: newId('c'), text, done: false }]);
    setNewItem('');
  }

  function onItemKey(e: KeyboardEvent<HTMLInputElement>, item: ChecklistItem, index: number) {
    if (e.key === 'Enter') {
      e.preventDefault();
      addRef.current?.focus();
    } else if (e.key === 'Backspace' && item.text === '') {
      e.preventDefault();
      setItems((xs) => xs.filter((x) => x.id !== item.id));
      const prev = open[index - 1];
      if (prev) setTimeout(() => itemRefs.current.get(prev.id)?.focus());
    }
  }

  async function remove() {
    await flush();
    if (exists.current) {
      deleted.current = true;
      await moveToTrash(noteId);
      toast('Moved to trash', { action: { label: 'Undo', onClick: () => void restoreFromTrash(noteId) } });
    }
    goBack('/notes');
  }

  const renderItem = (item: ChecklistItem, index: number) => (
    <li key={item.id} className={'check-item' + (item.done ? ' done' : '')}>
      <input
        type="checkbox"
        checked={item.done}
        aria-label={(item.done ? 'Mark not done: ' : 'Mark done: ') + (item.text || 'item')}
        onChange={(e) => setItems((xs) => xs.map((x) => (x.id === item.id ? { ...x, done: e.target.checked } : x)))}
      />
      <input
        ref={(el) => {
          if (el) itemRefs.current.set(item.id, el);
          else itemRefs.current.delete(item.id);
        }}
        className="check-text"
        value={item.text}
        aria-label={`Item ${index + 1}`}
        onChange={(e) => setItems((xs) => xs.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)))}
        onKeyDown={(e) => onItemKey(e, item, index)}
      />
      <button
        className="icon-btn check-remove"
        aria-label={'Remove item: ' + (item.text || 'empty')}
        onClick={() => setItems((xs) => xs.filter((x) => x.id !== item.id))}
      >
        <X size={18} />
      </button>
    </li>
  );

  const style = { '--bg': `var(--note-${draft.color})` } as CSSProperties;

  return (
    <div className="screen note-editor" style={style}>
      <TopBar
        title={exists.current ? 'Note' : 'New note'}
        back="/notes"
        actions={
          <>
            <SavedBadge state={state} />
            <button
              className={'icon-btn' + (draft.pinned ? ' active' : '')}
              aria-label="Pin"
              aria-pressed={draft.pinned}
              title={draft.pinned ? 'Unpin' : 'Pin'}
              onClick={() => set({ pinned: !draft.pinned })}
            >
              <Pin size={20} fill={draft.pinned ? 'currentColor' : 'none'} />
            </button>
            <button className="icon-btn" aria-label="Delete note" title="Delete note" onClick={() => void remove()}>
              <Trash2 size={20} />
            </button>
          </>
        }
      />

      <div className="content">
        {current?.deletedAt && (
          <div className="banner banner-danger">
            <span className="grow">This note is in the trash.</span>
            <button className="btn btn-sm" onClick={() => void restoreFromTrash(noteId)}>
              Restore
            </button>
          </div>
        )}
        <input
          className="note-title-input"
          placeholder="Title"
          aria-label="Title"
          value={draft.title}
          maxLength={200}
          onChange={(e) => set({ title: e.target.value })}
          autoFocus={!note}
        />

        {draft.checklist ? (
          <div className="checklist-wrap">
            <ul className="checklist" aria-label="Checklist items">
              {open.map(renderItem)}
            </ul>
            <div className="check-add">
              <Plus size={20} aria-hidden="true" />
              <input
                ref={addRef}
                className="check-text"
                placeholder="Add item"
                aria-label="Add item"
                value={newItem}
                onChange={(e) => setNewItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addItem();
                  }
                }}
                onBlur={addItem}
              />
            </div>
            {done.length > 0 && (
              <>
                <button className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                  {showDone ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  Done ({done.length})
                </button>
                {showDone && (
                  <ul className="checklist" aria-label="Done items">
                    {done.map(renderItem)}
                  </ul>
                )}
              </>
            )}
          </div>
        ) : (
          <AutoGrowTextarea
            className="note-body-input"
            placeholder="Write anything…"
            aria-label="Note"
            value={draft.body}
            onChange={(e) => set({ body: e.target.value })}
          />
        )}
      </div>

      <div className="note-toolbar">
        <div className="note-toolbar-inner">
          {showColors && (
            <div className="color-swatches" role="radiogroup" aria-label="Note colour">
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  role="radio"
                  aria-checked={draft.color === c.value}
                  aria-label={c.label}
                  title={c.label}
                  className="swatch"
                  style={{ background: `var(--note-${c.value})` }}
                  onClick={() => {
                    set({ color: c.value });
                    setShowColors(false);
                  }}
                />
              ))}
            </div>
          )}
          <div className="row">
            <button
              className={'icon-btn' + (draft.checklist ? ' active' : '')}
              aria-label="Checklist"
              aria-pressed={!!draft.checklist}
              title={draft.checklist ? 'Turn into text' : 'Turn into checklist'}
              onClick={toggleChecklist}
            >
              <ListChecks size={21} />
            </button>
            <button
              className={'icon-btn' + (showColors ? ' active' : '')}
              aria-label="Colour"
              aria-expanded={showColors}
              title="Colour"
              onClick={() => setShowColors((v) => !v)}
            >
              <Palette size={21} />
            </button>
            <span className="grow note-edited">{current ? `Edited ${timeAgo(current.updatedAt)}` : ''}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
