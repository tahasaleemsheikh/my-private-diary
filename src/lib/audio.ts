import type { Bytes } from './crypto';

/** Voice notes are capped at 10 minutes. */
export const MAX_RECORDING_SECONDS = 600;

const CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

/** The best recording format this browser supports ('' = let the browser choose). */
export function pickAudioMime(
  isSupported: (type: string) => boolean = (t) =>
    typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(t),
): string {
  return CANDIDATES.find((t) => isSupported(t)) ?? '';
}

export function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/** 75 -> "1:15" */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A friendly explanation for microphone errors. */
export function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'Microphone access is blocked. Allow the microphone for this app in your browser or phone settings, then try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No microphone was found on this device.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'The microphone is being used by another app.';
  if (!canRecord()) return 'This browser cannot record audio.';
  return 'Could not start recording.';
}

export interface Recording {
  bytes: Bytes;
  mime: string;
  /** seconds */
  duration: number;
}

export interface Recorder {
  readonly mime: string;
  /** Seconds since recording started. */
  elapsed(): number;
  stop(): Promise<Recording>;
  cancel(): void;
}

/**
 * Starts recording from the microphone. Recording stops by itself after MAX_RECORDING_SECONDS,
 * and the result is passed to onAutoStop.
 */
export async function startRecording(onAutoStop?: (r: Recording) => void): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const wanted = pickAudioMime();
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(stream, wanted ? { mimeType: wanted, audioBitsPerSecond: 64_000 } : undefined);
  } catch {
    rec = new MediaRecorder(stream);
  }
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  const started = performance.now();
  const stopTracks = () => stream.getTracks().forEach((t) => t.stop());
  let finished: Promise<Recording> | null = null;
  let cap: ReturnType<typeof setTimeout> | undefined;

  const stop = (): Promise<Recording> => {
    if (finished) return finished;
    clearTimeout(cap);
    finished = new Promise<Recording>((resolve, reject) => {
      const duration = (performance.now() - started) / 1000;
      rec.onstop = async () => {
        stopTracks();
        try {
          const mime = rec.mimeType || wanted || 'audio/webm';
          const blob = new Blob(chunks, { type: mime });
          resolve({ bytes: new Uint8Array(await blob.arrayBuffer()), mime, duration: Math.min(duration, MAX_RECORDING_SECONDS) });
        } catch (e) {
          reject(e);
        }
      };
      rec.onerror = () => {
        stopTracks();
        reject(new Error('Recording failed'));
      };
      if (rec.state === 'inactive') void rec.onstop.call(rec, new Event('stop'));
      else rec.stop();
    });
    return finished;
  };

  rec.start(1000);
  cap = setTimeout(() => {
    void stop().then((r) => onAutoStop?.(r), () => undefined);
  }, MAX_RECORDING_SECONDS * 1000);

  return {
    mime: wanted,
    elapsed: () => (performance.now() - started) / 1000,
    stop,
    cancel() {
      clearTimeout(cap);
      finished = Promise.reject(new Error('cancelled'));
      finished.catch(() => undefined);
      rec.onstop = null;
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        /* already stopped */
      }
      stopTracks();
    },
  };
}
