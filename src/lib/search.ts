import { toInputString } from './money';
import { reasonOf } from './reasons';
import type { Category, Entry, Expense, Note } from './types';

export type HitKind = 'entry' | 'note' | 'expense';

export interface SearchHit {
  kind: HitKind;
  id: string;
  title: string;
  snippet: string;
  date: string;
  sortKey: string;
}

function terms(q: string): string[] {
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

function matches(haystack: string, ts: string[]): boolean {
  const h = haystack.toLowerCase();
  return ts.every((t) => h.includes(t));
}

/** A short piece of text around the first match. */
export function snippet(text: string, ts: string[], radius = 60): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  let pos = -1;
  for (const t of ts) {
    const p = lower.indexOf(t.replace(/^#/, ''));
    if (p >= 0 && (pos < 0 || p < pos)) pos = p;
  }
  if (pos < 0) return flat.slice(0, radius * 2);
  const start = Math.max(0, pos - radius);
  const end = Math.min(flat.length, pos + radius);
  return (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '');
}

export function searchAll(
  q: string,
  data: { entries: Entry[]; notes: Note[]; expenses: Expense[]; categories: Category[]; currency: string },
): SearchHit[] {
  const ts = terms(q);
  if (!ts.length) return [];
  const hits: SearchHit[] = [];
  for (const e of data.entries) {
    const hay = `${e.title}\n${e.body}\n${e.tags.map((t) => '#' + t).join(' ')}`;
    if (matches(hay, ts)) {
      hits.push({
        kind: 'entry',
        id: e.id,
        title: e.title || 'Untitled entry',
        snippet: snippet(e.body || e.tags.map((t) => '#' + t).join(' '), ts),
        date: e.date,
        sortKey: e.date + e.time,
      });
    }
  }
  for (const n of data.notes) {
    const list = n.checklist?.map((c) => c.text).join('\n') ?? '';
    const hay = `${n.title}\n${n.body}\n${list}`;
    if (matches(hay, ts)) {
      hits.push({
        kind: 'note',
        id: n.id,
        title: n.title || 'Untitled note',
        snippet: snippet(n.body || list, ts),
        date: new Date(n.updatedAt).toISOString().slice(0, 10),
        sortKey: new Date(n.updatedAt).toISOString(),
      });
    }
  }
  const cats = new Map(data.categories.map((c) => [c.id, c]));
  for (const x of data.expenses) {
    const cat = cats.get(x.categoryId);
    const why = x.type === 'expense' ? (reasonOf(x.reason)?.label ?? '') : '';
    const hay = `${x.note}\n${cat?.name ?? ''}\n${toInputString(x.amount, data.currency)}\n${x.type}\n${why}`;
    if (matches(hay, ts)) {
      hits.push({
        kind: 'expense',
        id: x.id,
        title: x.note || cat?.name || 'Expense',
        snippet: cat ? `${cat.emoji} ${cat.name}` : '',
        date: x.date,
        sortKey: x.date,
      });
    }
  }
  return hits.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
}
