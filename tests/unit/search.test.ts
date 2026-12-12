import { describe, expect, it } from 'vitest';
import { searchAll, snippet } from '../../src/lib/search';
import type { Category, Entry, Expense, Note } from '../../src/lib/types';

const entries: Entry[] = [
  {
    id: 'e1', kind: 'entry', createdAt: 1, updatedAt: 1, journalId: 'j', date: '2026-12-10', time: '08:00',
    title: 'Morning coffee', body: 'Had coffee with Sara in the morning before work.', mood: 4,
    tags: ['travel', 'friends'], photos: [], favorite: false,
  },
  {
    id: 'e2', kind: 'entry', createdAt: 1, updatedAt: 1, journalId: 'j', date: '2026-12-11', time: '21:00',
    title: 'Evening', body: 'Drank coffee alone.', mood: 3, tags: ['work'], photos: [], favorite: false,
  },
];

const notes: Note[] = [
  {
    id: 'n1', kind: 'note', createdAt: 1, updatedAt: Date.UTC(2026, 11, 9), title: 'Groceries list', body: '',
    pinned: false, color: 'default',
    checklist: [
      { id: 'c1', text: 'Milk', done: false },
      { id: 'c2', text: 'Coffee beans', done: true },
    ],
  },
];

const categories: Category[] = [
  { id: 'cat-groceries', name: 'Groceries', emoji: '🛒', type: 'expense' },
  { id: 'cat-snacks', name: 'Snacks', emoji: '🍫', type: 'expense' },
];

const expenses: Expense[] = [
  {
    id: 'x1', kind: 'expense', createdAt: 1, updatedAt: 1, type: 'expense', amount: 150000,
    categoryId: 'cat-groceries', date: '2026-12-08', note: 'Weekly shop', method: 'cash',
  },
  {
    id: 'x2', kind: 'expense', createdAt: 1, updatedAt: 1, type: 'expense', amount: 4500,
    categoryId: 'cat-snacks', date: '2026-12-07', note: 'Chocolate', method: 'card', reason: 'impulse',
  },
];

const data = { entries, notes, expenses, categories, currency: 'USD' };

describe('searchAll', () => {
  it('returns nothing for an empty query', () => {
    expect(searchAll('   ', data)).toEqual([]);
  });

  it('matches all words (AND), any case', () => {
    expect(searchAll('COFFEE morning', data).map((h) => h.id)).toEqual(['e1']);
    expect(searchAll('coffee', data).map((h) => h.id)).toEqual(['e2', 'e1', 'n1']);
  });

  it('finds tags with #', () => {
    expect(searchAll('#travel', data).map((h) => h.id)).toEqual(['e1']);
    expect(searchAll('#work', data).map((h) => h.id)).toEqual(['e2']);
  });

  it('searches checklist items in notes', () => {
    const hits = searchAll('milk', data);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ kind: 'note', id: 'n1', title: 'Groceries list' });
  });

  it('finds expenses by category, note and amount', () => {
    expect(searchAll('weekly', data).map((h) => h.id)).toEqual(['x1']);
    expect(searchAll('1500', data).map((h) => h.id)).toEqual(['x1']);
    expect(searchAll('groceries', data).map((h) => h.kind).sort()).toEqual(['expense', 'note']);
  });

  it('finds expenses by their spending reason', () => {
    expect(searchAll('impulse', data).map((h) => h.id)).toEqual(['x2']);
    expect(searchAll('IMPULSE choc', data).map((h) => h.id)).toEqual(['x2']);
    expect(searchAll('planned', data)).toEqual([]);
  });

  it('gives untitled items a readable title', () => {
    const untitled = { ...data, entries: [{ ...entries[0], title: '' }] };
    expect(searchAll('sara', untitled)[0].title).toBe('Untitled entry');
  });
});

describe('snippet', () => {
  it('cuts around the first match with ellipses', () => {
    const text = 'a'.repeat(200) + ' needle ' + 'b'.repeat(200);
    const s = snippet(text, ['needle'], 20);
    expect(s.startsWith('…')).toBe(true);
    expect(s.endsWith('…')).toBe(true);
    expect(s).toContain('needle');
    expect(s.length).toBeLessThanOrEqual(42);
  });

  it('starts at the beginning when there is no match, and squashes whitespace', () => {
    expect(snippet('hello\n\n  world', ['zzz'])).toBe('hello world');
  });

  it('ignores the # of a tag term', () => {
    expect(snippet('we went on travel', ['#travel'])).toBe('we went on travel');
  });
});
