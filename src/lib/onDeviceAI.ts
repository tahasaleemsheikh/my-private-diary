/**
 * Optional on-device summaries with the browser's built-in Summarizer API (Chrome's Gemini Nano).
 * The model runs on this device; text never leaves it. When the browser doesn't offer it,
 * everything here quietly reports "unavailable" — there is no network fallback, ever.
 */

export type AIAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface SummarizerInstance {
  summarize(text: string, opts?: { context?: string }): Promise<string>;
  destroy?(): void;
}

interface DownloadMonitor {
  addEventListener(type: 'downloadprogress', cb: (e: { loaded: number }) => void): void;
}

interface SummarizerStatic {
  availability(opts?: Record<string, unknown>): Promise<AIAvailability>;
  create(opts?: Record<string, unknown> & { monitor?: (m: DownloadMonitor) => void }): Promise<SummarizerInstance>;
}

function summarizerApi(): SummarizerStatic | null {
  const s = (globalThis as { Summarizer?: unknown }).Summarizer as Partial<SummarizerStatic> | undefined;
  return s && typeof s.availability === 'function' && typeof s.create === 'function' ? (s as SummarizerStatic) : null;
}

const OPTIONS = { type: 'key-points', format: 'plain-text', length: 'short' } as const;

/** Whether this browser can summarise on the device. Never throws. */
export async function summarizerAvailability(): Promise<AIAvailability> {
  const api = summarizerApi();
  if (!api) return 'unavailable';
  try {
    const a = await api.availability(OPTIONS);
    return a === 'available' || a === 'downloadable' || a === 'downloading' ? a : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/** Keeps the input within what small on-device models accept. */
export const MAX_INPUT_CHARS = 12_000;

/**
 * Summarises `text` on the device. `onProgress` gets 0..1 while the model downloads (first use only).
 * Throws when the browser can't do it.
 */
export async function summarizeOnDevice(
  text: string,
  opts: { context?: string; onProgress?: (loaded: number) => void } = {},
): Promise<string> {
  const api = summarizerApi();
  if (!api) throw new Error('On-device summaries are not available in this browser.');
  const input = text.length > MAX_INPUT_CHARS ? text.slice(0, MAX_INPUT_CHARS) : text;
  const s = await api.create({
    ...OPTIONS,
    sharedContext: 'Entries from one week of a personal diary.',
    monitor(m: DownloadMonitor) {
      m.addEventListener('downloadprogress', (e) => opts.onProgress?.(e.loaded));
    },
  });
  try {
    return (await s.summarize(input, opts.context ? { context: opts.context } : undefined)).trim();
  } finally {
    s.destroy?.();
  }
}
