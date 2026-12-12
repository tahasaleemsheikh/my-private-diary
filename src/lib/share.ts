/**
 * "Share to diary": Android's share sheet opens the installed app at
 *   <base>?share_title=…&share_text=…&share_url=…
 * (see share_target in vite.config.ts). The shared content is parked in sessionStorage
 * until the diary is unlocked, then a new entry is pre-filled with it.
 */

export interface SharedContent {
  title?: string;
  text?: string;
  url?: string;
}

const KEY = 'mpd-share';
const MAX_TEXT = 20_000;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type LocationLike = Pick<Location, 'search' | 'pathname'>;
type HistoryLike = Pick<History, 'replaceState' | 'state'>;

/** Reads shared content from a query string, or null if there is none. */
export function parseShareParams(search: string): SharedContent | null {
  const p = new URLSearchParams(search);
  const clean = (k: string) => p.get(k)?.trim().slice(0, MAX_TEXT) || undefined;
  const title = clean('share_title');
  const text = clean('share_text');
  const url = clean('share_url');
  if (!title && !text && !url) return null;
  const out: SharedContent = {};
  if (title) out.title = title;
  if (text) out.text = text;
  if (url) out.url = url;
  return out;
}

/** Called once at start-up. */
export function captureShare(
  loc: LocationLike | undefined = typeof location !== 'undefined' ? location : undefined,
  storage: StorageLike | undefined = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined,
  hist: HistoryLike | undefined = typeof history !== 'undefined' ? history : undefined,
): void {
  if (!loc || !storage || !hist) return;
  try {
    const shared = parseShareParams(loc.search);
    if (!shared) return;
    storage.setItem(KEY, JSON.stringify(shared));
    // Drop the query string and open a new entry once the diary is unlocked.
    hist.replaceState(hist.state, '', loc.pathname + '#/entry/new?share=1');
  } catch {
    /* storage blocked: ignore */
  }
}

/** Shared content waiting to be used, without forgetting it. */
export function peekPendingShare(storage: StorageLike | undefined = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined): SharedContent | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as SharedContent;
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

export function clearPendingShare(storage: StorageLike | undefined = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Returns (and forgets) content shared into the app, if any. */
export function takePendingShare(storage?: StorageLike): SharedContent | null {
  const v = peekPendingShare(storage);
  clearPendingShare(storage);
  return v;
}

/** Turns shared content into a title and body for a new entry. */
export function shareToEntry(s: SharedContent): { title: string; body: string } {
  const text = s.text ?? '';
  const url = s.url && !text.includes(s.url) ? s.url : '';
  const titleOk = !!s.title && s.title.length <= 80 && s.title !== text;
  // A long title with nothing else is kept as the body, so nothing shared is lost.
  const lead = !titleOk && s.title && s.title !== text ? s.title : '';
  return {
    title: titleOk ? s.title! : '',
    body: [lead, text, url].filter(Boolean).join('\n\n'),
  };
}
