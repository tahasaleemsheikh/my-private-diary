import { useState } from 'react';
import { Hash, Plus, X } from 'lucide-react';

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .slice(0, 30);
}

export function TagInput({
  value,
  onChange,
  suggestions,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
}) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);

  const add = (raw: string) => {
    const parts = raw.split(',').map(normalizeTag).filter(Boolean);
    const next = [...value];
    for (const t of parts) if (!next.includes(t)) next.push(t);
    if (next.length !== value.length) onChange(next);
    setText('');
  };

  const remove = (t: string) => onChange(value.filter((x) => x !== t));

  const q = normalizeTag(text);
  const shown = suggestions.filter((s) => !value.includes(s) && (!q || s.includes(q))).slice(0, 6);

  return (
    <div className="tag-box">
      <div className="tag-input">
        <Hash size={17} className="faint" aria-hidden="true" />
        {value.map((t) => (
          <span key={t} className="chip chip-active">
            <span className="chip-btn">#{t}</span>
            <button className="chip-x" onClick={() => remove(t)} aria-label={`Remove tag ${t}`}>
              <X size={14} />
            </button>
          </span>
        ))}
        <input
          aria-label="Add tag"
          placeholder={value.length ? 'Add tag…' : 'Add tags, e.g. family, work'}
          value={text}
          enterKeyHint="done"
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (text.trim()) add(text);
          }}
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(',')) add(v);
            else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              if (text.trim()) add(text);
            } else if (e.key === 'Backspace' && !text && value.length) {
              remove(value[value.length - 1]);
            }
          }}
        />
      </div>
      {(focused || q) && shown.length > 0 && (
        <div className="tag-suggest" aria-label="Suggested tags">
          {shown.map((s) => (
            <button
              key={s}
              className="chip chip-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(s)}
              aria-label={`Add tag ${s}`}
            >
              <Plus size={13} aria-hidden="true" /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
