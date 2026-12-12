import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Clock,
  ImagePlus,
  LayoutTemplate,
  Lightbulb,
  Lock,
  MapPin,
  Mic,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  EmptyState,
  Modal,
  MoodPicker,
  Photo,
  SavedBadge,
  TopBar,
  useAutosave,
  useConfirm,
  useToast,
} from '../components/ui';
import { TagInput } from '../components/diary/TagInput';
import { PlaceChip, RecordingBar, VoiceNotePlayer } from '../components/diary/VoiceNotes';
import { canRecord, micErrorMessage, startRecording, type Recorder, type Recording } from '../lib/audio';
import { friendlyDate, nowTime, todayStr } from '../lib/dates';
import { newId } from '../lib/defaults';
import { pickFile, processImage } from '../lib/files';
import { GeoError, captureLocation } from '../lib/geo';
import { TEMPLATES, randomPrompt, type Template } from '../lib/prompts';
import { goBack } from '../lib/router';
import { clearPendingShare, peekPendingShare, shareToEntry } from '../lib/share';
import { useDiary } from '../lib/store';
import { topTags, wordCount } from '../lib/stats';
import type { AudioRef, Entry, Mood, PhotoRef, Settings } from '../lib/types';
import '../styles/diary.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GEO_CONSENT_KEY = 'mpd-geo-consent';

function hasContent(e: Entry): boolean {
  return !!(
    e.title.trim() ||
    e.body.trim() ||
    e.mood ||
    e.photos.length ||
    e.tags.length ||
    e.audio?.length ||
    e.place
  );
}

function makeNew(query: URLSearchParams, settings: Settings, journalIds: string[]): Entry {
  const now = Date.now();
  const qDate = query.get('date');
  const qJournal = query.get('journal');
  const qMood = Number(query.get('mood'));
  // Text shared from another app (Android share sheet). Read here, forgotten after mount.
  const shared = query.get('share') === '1' ? peekPendingShare() : null;
  const fromShare = shared ? shareToEntry(shared) : { title: '', body: '' };
  return {
    id: newId('e-'),
    kind: 'entry',
    journalId: qJournal && journalIds.includes(qJournal) ? qJournal : settings.defaultJournalId,
    date: qDate && DATE_RE.test(qDate) ? qDate : todayStr(),
    time: nowTime(),
    title: fromShare.title,
    body: fromShare.body,
    mood: qMood >= 1 && qMood <= 5 ? (qMood as Mood) : null,
    tags: [],
    photos: [],
    favorite: false,
    audio: [],
    place: null,
    weather: null,
    createdAt: now,
    updatedAt: now,
  };
}

export default function EntryEditor({ id, query }: { id: string | null; query: URLSearchParams }) {
  const { get } = useDiary();
  const existing = id ? get(id) : undefined;
  if (id && (!existing || existing.kind !== 'entry')) {
    return (
      <div className="screen">
        <TopBar title="Entry" back="/journal" />
        <div className="content">
          <EmptyState
            icon={<BookOpen size={28} />}
            title="Entry not found"
            text="It may have been deleted."
            action={
              <button className="btn btn-primary" onClick={() => goBack('/journal')}>
                Back to diary
              </button>
            }
          />
        </div>
      </div>
    );
  }
  return <Editor initial={existing as Entry | undefined} query={query} />;
}

function Editor({ initial, query }: { initial?: Entry; query: URLSearchParams }) {
  const { settings, journals, entries, vault, save, restoreFromTrash } = useDiary();
  const toast = useToast();
  const confirm = useConfirm();

  const [draft, setDraft] = useState<Entry>(
    () => initial ?? makeNew(query, settings, journals.map((j) => j.id)),
  );
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const persisted = useRef(!!initial);
  const deleted = useRef(false);

  const [prompt, setPrompt] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [viewing, setViewing] = useState<PhotoRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [recorder, setRecorder] = useState<Recorder | null>(null);
  const [recSeconds, setRecSeconds] = useState(0);
  const recRef = useRef<Recorder | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const persist = useCallback(
    async (d: Entry) => {
      if (deleted.current) return;
      if (!persisted.current && !hasContent(d)) return;
      await save(d);
      if (!persisted.current) {
        persisted.current = true;
        // Give the page a real address without remounting the editor.
        history.replaceState(history.state, '', '#/entry/' + d.id);
      }
    },
    [save],
  );

  const { state: saveState, flush } = useAutosave(draft, persist);

  // A new entry that already has content (e.g. a mood picked on Home, or shared text) should be saved.
  useEffect(() => {
    if (query.get('share') === '1') clearPendingShare();
    if (!initial && hasContent(draftRef.current)) setDraft((d) => ({ ...d }));
  }, []);

  // Recording timer, and never leave the microphone on after leaving the screen.
  useEffect(() => {
    if (!recorder) return;
    const t = setInterval(() => setRecSeconds(recorder.elapsed()), 250);
    return () => clearInterval(t);
  }, [recorder]);
  useEffect(() => () => recRef.current?.cancel(), []);

  // Ctrl/Cmd + S saves now.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flush();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flush]);

  // Grow the writing area with its text (CSS field-sizing does this where supported).
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content'))) return;
    el.style.height = 'auto';
    el.style.height = Math.max(el.scrollHeight, 240) + 'px';
  }, [draft.body, settings.textSize, settings.diaryFont]);

  const set = <K extends keyof Entry>(key: K, value: Entry[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const tagSuggestions = useMemo(() => topTags(entries, 40).map((t) => t.tag), [entries]);
  const words = wordCount(draft.title) + wordCount(draft.body);

  const focusBody = () =>
    setTimeout(() => {
      const el = bodyRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 30);

  async function addPhotos() {
    if (!vault) return;
    const files = await pickFile('image/*', true);
    if (!files.length) return;
    setBusy(true);
    const refs: PhotoRef[] = [];
    try {
      for (const f of files) {
        const pid = newId('p-');
        const full = await processImage(f, 1600);
        const thumb = await processImage(f, 360, 0.75);
        await vault.putBlob(pid, full.bytes, full.mime);
        await vault.putBlob('th_' + pid, thumb.bytes, thumb.mime);
        refs.push({ id: pid, w: full.w, h: full.h });
      }
    } catch (e) {
      console.error(e);
      toast('Could not add that photo', { tone: 'error' });
    } finally {
      if (refs.length) {
        setDraft((d) => ({ ...d, photos: [...d.photos, ...refs] }));
        toast(refs.length === 1 ? 'Photo added' : `${refs.length} photos added`);
      }
      setBusy(false);
    }
  }

  async function removePhoto(p: PhotoRef) {
    const ok = await confirm({
      title: 'Remove this photo?',
      message: 'The photo will be deleted from this entry.',
      confirmLabel: 'Remove photo',
      danger: true,
    });
    if (!ok) return;
    setDraft((d) => ({ ...d, photos: d.photos.filter((x) => x.id !== p.id) }));
    setViewing(null);
    try {
      await vault?.deleteBlobs([p.id, 'th_' + p.id]);
    } catch (e) {
      console.error(e);
    }
  }

  // -- voice notes ----------------------------------------------------------

  async function saveClip(r: Recording) {
    if (!vault) return;
    if (!r.bytes.length || r.duration < 0.5) {
      toast('That recording was too short');
      return;
    }
    const clipId = newId('a-');
    try {
      await vault.putBlob(clipId, r.bytes, r.mime);
      const clip: AudioRef = { id: clipId, duration: Math.round(r.duration * 10) / 10, mime: r.mime };
      setDraft((d) => ({ ...d, audio: [...(d.audio ?? []), clip] }));
      toast('Voice note added');
    } catch (e) {
      console.error(e);
      toast('Could not save the voice note', { tone: 'error' });
    }
  }

  async function startRec() {
    if (recRef.current) return;
    if (!canRecord()) {
      toast('This browser cannot record audio.', { tone: 'error' });
      return;
    }
    try {
      const r = await startRecording((auto) => {
        recRef.current = null;
        setRecorder(null);
        toast('Recording stopped at 10 minutes');
        void saveClip(auto);
      });
      recRef.current = r;
      setRecSeconds(0);
      setRecorder(r);
    } catch (e) {
      console.error(e);
      toast(micErrorMessage(e), { tone: 'error', duration: 7000 });
    }
  }

  async function stopRec() {
    const r = recRef.current;
    if (!r) return;
    recRef.current = null;
    setRecorder(null);
    try {
      await saveClip(await r.stop());
    } catch (e) {
      console.error(e);
      toast('Could not save the voice note', { tone: 'error' });
    }
  }

  function cancelRec() {
    recRef.current?.cancel();
    recRef.current = null;
    setRecorder(null);
  }

  async function removeClip(a: AudioRef) {
    const ok = await confirm({
      title: 'Delete this voice note?',
      message: 'The recording will be deleted from this entry.',
      confirmLabel: 'Delete voice note',
      danger: true,
    });
    if (!ok) return;
    setDraft((d) => ({ ...d, audio: (d.audio ?? []).filter((x) => x.id !== a.id) }));
    try {
      await vault?.deleteBlobs([a.id]);
    } catch (e) {
      console.error(e);
    }
  }

  // -- location & weather ---------------------------------------------------

  async function addLocation() {
    let consented = false;
    try {
      consented = localStorage.getItem(GEO_CONSENT_KEY) === '1';
    } catch {
      /* storage blocked */
    }
    if (!consented) {
      const ok = await confirm({
        title: 'Add location & weather?',
        message:
          'Your phone will be asked for your location. The approximate place (about 1 km) is then looked up online to get the place name (BigDataCloud) and the weather (Open-Meteo). Nothing from your diary is sent.',
        confirmLabel: 'Add location',
      });
      if (!ok) return;
      try {
        localStorage.setItem(GEO_CONSENT_KEY, '1');
      } catch {
        /* storage blocked */
      }
    }
    setLocating(true);
    try {
      const { place, weather } = await captureLocation();
      setDraft((d) => ({ ...d, place, weather }));
      if (!place.name && !weather) toast('Location added. Place name and weather need an internet connection.');
      else if (!weather) toast('Location added. Weather is not available right now.');
    } catch (e) {
      toast(e instanceof GeoError ? e.message : 'Could not get your location', { tone: 'error', duration: 7000 });
    } finally {
      setLocating(false);
    }
  }

  async function onDelete() {
    const d = draftRef.current;
    deleted.current = true;
    cancelRec();
    if (persisted.current) {
      await save({ ...d, deletedAt: Date.now() });
      toast('Moved to trash', { action: { label: 'Undo', onClick: () => void restoreFromTrash(d.id) } });
    } else if ((d.photos.length || d.audio?.length) && vault) {
      await vault.deleteBlobs([...d.photos.flatMap((p) => [p.id, 'th_' + p.id]), ...(d.audio ?? []).map((a) => a.id)]);
    }
    goBack('/journal');
  }

  function applyTemplate(t: Template) {
    setDraft((d) => ({
      ...d,
      title: d.title.trim() ? d.title : t.title,
      body: d.body.trim() ? d.body.replace(/\s*$/, '') + '\n\n' + t.body : t.body,
    }));
    setShowTemplates(false);
    focusBody();
  }

  function applyPrompt(p: string) {
    setDraft((d) =>
      d.title.trim()
        ? { ...d, body: (d.body.trim() ? d.body.replace(/\s*$/, '') + '\n\n' : '') + p + '\n' }
        : { ...d, title: p },
    );
    setPrompt(null);
    focusBody();
  }

  const fontClass = settings.diaryFont === 'sans' ? 'sans' : 'serif';
  const sizeClass = 'size-' + settings.textSize;
  const isPersisted = persisted.current;

  return (
    <div className="screen">
      <TopBar
        title={isPersisted ? friendlyDate(draft.date) : 'New entry'}
        back="/journal"
        actions={
          <>
            <SavedBadge state={saveState} />
            <button
              className={'icon-btn fav-btn' + (draft.favorite ? ' active' : '')}
              aria-label="Favourite"
              aria-pressed={draft.favorite}
              title="Favourite"
              onClick={() => set('favorite', !draft.favorite)}
            >
              <Star size={21} fill={draft.favorite ? 'currentColor' : 'none'} />
            </button>
            <button className="icon-btn" aria-label="Delete entry" title="Delete entry" onClick={() => void onDelete()}>
              <Trash2 size={21} />
            </button>
          </>
        }
      />

      <div className="content">
        <div className={`editor ${fontClass} ${sizeClass}`}>
          {draft.deletedAt && (
            <div className="banner banner-danger">
              <Trash2 size={18} aria-hidden="true" />
              <span className="grow">This entry is in the trash.</span>
              <button className="btn btn-sm" onClick={() => set('deletedAt', null)}>
                Restore
              </button>
            </div>
          )}

          <div className="editor-meta">
            <label className="meta-field">
              <CalendarDays size={16} aria-hidden="true" />
              <span className="sr-only">Date</span>
              <input
                type="date"
                value={draft.date}
                onChange={(e) => e.target.value && set('date', e.target.value)}
              />
            </label>
            <label className="meta-field">
              <Clock size={16} aria-hidden="true" />
              <span className="sr-only">Time</span>
              <input type="time" value={draft.time} onChange={(e) => e.target.value && set('time', e.target.value)} />
            </label>
            {journals.length > 0 && (
              <label className="meta-field">
                <BookOpen size={16} aria-hidden="true" />
                <span className="sr-only">Journal</span>
                <select value={draft.journalId} onChange={(e) => set('journalId', e.target.value)}>
                  {journals.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.name}
                    </option>
                  ))}
                  {!journals.some((j) => j.id === draft.journalId) && <option value={draft.journalId}>Other</option>}
                </select>
              </label>
            )}
          </div>

          <div>
            <div className="editor-label">How do you feel?</div>
            <MoodPicker value={draft.mood} onChange={(m) => set('mood', m)} />
          </div>

          <div className="editor-tools">
            <button className="btn btn-sm btn-ghost" onClick={() => setShowTemplates(true)}>
              <LayoutTemplate size={17} aria-hidden="true" /> Templates
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => setPrompt(randomPrompt(prompt ?? undefined))}>
              <Lightbulb size={17} aria-hidden="true" /> Inspire me
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => void addPhotos()} disabled={busy}>
              <ImagePlus size={17} aria-hidden="true" /> {busy ? 'Adding…' : 'Add photo'}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => void startRec()} disabled={!!recorder}>
              <Mic size={17} aria-hidden="true" /> Record voice note
            </button>
            {!draft.place && (
              <button className="btn btn-sm btn-ghost" onClick={() => void addLocation()} disabled={locating}>
                <MapPin size={17} aria-hidden="true" /> {locating ? 'Finding location…' : 'Add location & weather'}
              </button>
            )}
          </div>

          {recorder && <RecordingBar seconds={recSeconds} onStop={() => void stopRec()} onCancel={cancelRec} />}

          {(draft.place || draft.weather) && (
            <PlaceChip
              place={draft.place}
              weather={draft.weather}
              onRemove={() => setDraft((d) => ({ ...d, place: null, weather: null }))}
            />
          )}

          {prompt && (
            <div className="prompt-card" role="region" aria-label="Writing prompt">
              <div className="row between">
                <span className="prompt-kicker">
                  <Lightbulb size={15} aria-hidden="true" /> Writing prompt
                </span>
                <button className="icon-btn icon-btn-sm" aria-label="Close prompt" onClick={() => setPrompt(null)}>
                  <X size={18} />
                </button>
              </div>
              <p className="prompt-text">{prompt}</p>
              <div className="row">
                <button className="btn btn-sm btn-primary" onClick={() => applyPrompt(prompt)}>
                  Use this
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  aria-label="Another prompt"
                  onClick={() => setPrompt(randomPrompt(prompt))}
                >
                  <RefreshCw size={15} aria-hidden="true" /> Another
                </button>
              </div>
            </div>
          )}

          <input
            className="editor-title"
            aria-label="Title"
            placeholder="Title"
            value={draft.title}
            maxLength={200}
            enterKeyHint="next"
            onChange={(e) => set('title', e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                bodyRef.current?.focus();
              }
            }}
          />

          <textarea
            ref={bodyRef}
            className="editor-body"
            aria-label="Write your entry"
            placeholder="What's on your mind today?"
            value={draft.body}
            onChange={(e) => set('body', e.target.value)}
            autoFocus={!initial && !draft.mood}
          />

          {draft.photos.length > 0 && (
            <div className="photo-grid">
              {draft.photos.map((p, i) => (
                <button
                  key={p.id}
                  className="photo-tile"
                  aria-label={`Open photo ${i + 1}`}
                  onClick={() => setViewing(p)}
                >
                  <Photo id={p.id} />
                </button>
              ))}
            </div>
          )}

          {!!draft.audio?.length && (
            <div className="voice-list" aria-label="Voice notes">
              {draft.audio.map((a, i) => (
                <VoiceNotePlayer key={a.id} clip={a} index={i} onDelete={() => void removeClip(a)} />
              ))}
            </div>
          )}

          <TagInput value={draft.tags} onChange={(t) => set('tags', t)} suggestions={tagSuggestions} />

          <div className="editor-foot">
            <span>
              {words} {words === 1 ? 'word' : 'words'}
            </span>
            <span className="row" style={{ gap: 6 }}>
              <Lock size={13} aria-hidden="true" /> Encrypted
            </span>
          </div>
        </div>
      </div>

      <Modal open={showTemplates} onClose={() => setShowTemplates(false)} title="Templates">
        <p className="small muted">Start from a guided layout. Your text stays; the template is added below it.</p>
        <div className="list">
          {TEMPLATES.map((t) => (
            <button key={t.id} className="list-row" onClick={() => applyTemplate(t)}>
              <span className="list-icon" aria-hidden="true">
                {t.emoji}
              </span>
              <span className="grow">
                <span className="block" style={{ fontWeight: 600 }}>
                  {t.name}
                </span>
                <span className="small muted block truncate">{t.body.split('\n')[0]}</span>
              </span>
            </button>
          ))}
        </div>
      </Modal>

      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title="Photo"
        wide
        footer={
          viewing && (
            <>
              <button className="btn btn-danger" onClick={() => void removePhoto(viewing)}>
                <Trash2 size={17} aria-hidden="true" /> Remove photo
              </button>
              <button className="btn" onClick={() => setViewing(null)}>
                Close
              </button>
            </>
          )
        }
      >
        {viewing && <Photo id={viewing.id} full className="photo-full" alt="Entry photo" />}
      </Modal>
    </div>
  );
}
