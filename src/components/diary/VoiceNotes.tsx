import { useRef, useState } from 'react';
import { Pause, Play, Square, Trash2, X } from 'lucide-react';
import { useBlobUrl } from '../ui';
import { MAX_RECORDING_SECONDS, formatDuration } from '../../lib/audio';
import { formatPlaceWeather } from '../../lib/geo';
import type { AudioRef, Place, Weather } from '../../lib/types';

/** Play/pause control for one encrypted voice note. */
export function VoiceNotePlayer({ clip, index, onDelete }: { clip: AudioRef; index: number; onDelete?: () => void }) {
  const url = useBlobUrl(clip.id);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const total = clip.duration > 0 ? clip.duration : 0;
  const pct = total ? Math.min(100, (pos / total) * 100) : 0;

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setPlaying(false));
    else a.pause();
  };

  return (
    <div className="voice-note" role="group" aria-label={`Voice note ${index + 1}, ${formatDuration(total)}`}>
      <button
        type="button"
        className="voice-play"
        onClick={toggle}
        disabled={!url}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
      >
        {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
      </button>
      <div className="voice-track" aria-hidden="true">
        <span style={{ width: pct + '%' }} />
      </div>
      <span className="voice-time num">
        {playing || pos > 0 ? `${formatDuration(pos)} / ${formatDuration(total)}` : formatDuration(total)}
      </span>
      {onDelete && (
        <button type="button" className="icon-btn icon-btn-sm" aria-label="Delete voice note" title="Delete voice note" onClick={onDelete}>
          <Trash2 size={17} />
        </button>
      )}
      {url && (
        <audio
          ref={audioRef}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setPos(0);
          }}
          onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        />
      )}
    </div>
  );
}

/** Shown while a voice note is being recorded. */
export function RecordingBar({ seconds, onStop, onCancel }: { seconds: number; onStop: () => void; onCancel: () => void }) {
  return (
    <div className="rec-bar" role="status" aria-live="polite">
      <span className="rec-dot" aria-hidden="true" />
      <span className="grow">
        Recording… <span className="num rec-time">{formatDuration(seconds)}</span>
        <span className="faint small"> / {formatDuration(MAX_RECORDING_SECONDS)}</span>
      </span>
      <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>
        Cancel
      </button>
      <button type="button" className="btn btn-sm btn-danger" onClick={onStop}>
        <Square size={13} fill="currentColor" aria-hidden="true" /> Stop recording
      </button>
    </div>
  );
}

/** "📍 Lahore, Pakistan · ⛅ 24°C" */
export function PlaceChip({ place, weather, onRemove }: { place?: Place | null; weather?: Weather | null; onRemove?: () => void }) {
  const text = formatPlaceWeather(place, weather);
  if (!text) return null;
  return (
    <div className="place-chip">
      <span className="truncate" title={weather ? `${text} — ${weather.label}` : text}>
        {text}
      </span>
      {weather && <span className="sr-only">{weather.label}</span>}
      {onRemove && (
        <button type="button" className="chip-x place-x" aria-label="Remove location" title="Remove location" onClick={onRemove}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}
