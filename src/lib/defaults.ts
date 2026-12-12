import { guessCurrency } from './money';
import type { Category, Journal, Settings } from './types';

export const APP_NAME = 'My Private Diary';
export const APP_VERSION = '1.0.0';
export const TRASH_DAYS = 30;

export const DEFAULT_JOURNAL_ID = 'journal-personal';
export const SETTINGS_ID = 'settings';

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat-food', name: 'Food & Dining', emoji: '🍔', type: 'expense' },
  { id: 'cat-groceries', name: 'Groceries', emoji: '🛒', type: 'expense' },
  { id: 'cat-transport', name: 'Transport', emoji: '🚗', type: 'expense' },
  { id: 'cat-fuel', name: 'Fuel', emoji: '⛽', type: 'expense' },
  { id: 'cat-bills', name: 'Bills & Utilities', emoji: '💡', type: 'expense' },
  { id: 'cat-rent', name: 'Rent', emoji: '🏠', type: 'expense' },
  { id: 'cat-mobile', name: 'Mobile & Internet', emoji: '📱', type: 'expense' },
  { id: 'cat-shopping', name: 'Shopping', emoji: '🛍️', type: 'expense' },
  { id: 'cat-health', name: 'Health', emoji: '💊', type: 'expense' },
  { id: 'cat-education', name: 'Education', emoji: '📚', type: 'expense' },
  { id: 'cat-fun', name: 'Entertainment', emoji: '🎬', type: 'expense' },
  { id: 'cat-family', name: 'Family', emoji: '👪', type: 'expense' },
  { id: 'cat-gifts', name: 'Gifts & Charity', emoji: '🎁', type: 'expense' },
  { id: 'cat-travel', name: 'Travel', emoji: '✈️', type: 'expense' },
  { id: 'cat-other', name: 'Other', emoji: '📦', type: 'expense' },
  { id: 'inc-salary', name: 'Salary', emoji: '💼', type: 'income' },
  { id: 'inc-business', name: 'Business', emoji: '🏪', type: 'income' },
  { id: 'inc-freelance', name: 'Freelance', emoji: '💻', type: 'income' },
  { id: 'inc-gift', name: 'Gift', emoji: '🎁', type: 'income' },
  { id: 'inc-other', name: 'Other income', emoji: '💰', type: 'income' },
];

export const UNKNOWN_CATEGORY: Category = { id: 'unknown', name: 'Uncategorised', emoji: '❔', type: 'expense' };

export function defaultSettings(now = Date.now()): Settings {
  return {
    id: SETTINGS_ID,
    kind: 'settings',
    createdAt: now,
    updatedAt: now,
    name: '',
    currency: guessCurrency(),
    theme: 'system',
    accent: 'indigo',
    diaryFont: 'serif',
    textSize: 'normal',
    autoLockMinutes: 5,
    weekStartsOn: 1,
    defaultJournalId: DEFAULT_JOURNAL_ID,
    categories: DEFAULT_CATEGORIES,
    monthlyBudget: null,
    categoryBudgets: {},
    hideAmounts: false,
  };
}

export function defaultJournal(now = Date.now()): Journal {
  return { id: DEFAULT_JOURNAL_ID, kind: 'journal', createdAt: now, updatedAt: now, name: 'Personal', color: '#4f46e5' };
}

export const JOURNAL_COLORS = ['#4f46e5', '#0d9488', '#e11d48', '#d97706', '#7c3aed', '#475569', '#2563eb', '#16a34a'];

export const MOODS: { value: 1 | 2 | 3 | 4 | 5; emoji: string; label: string }[] = [
  { value: 1, emoji: '😞', label: 'Awful' },
  { value: 2, emoji: '😕', label: 'Bad' },
  { value: 3, emoji: '😐', label: 'Okay' },
  { value: 4, emoji: '🙂', label: 'Good' },
  { value: 5, emoji: '😄', label: 'Great' },
];

export const PAY_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank' },
  { value: 'wallet', label: 'Wallet' },
] as const;

export function newId(prefix = ''): string {
  const r = crypto.getRandomValues(new Uint8Array(10));
  return prefix + Date.now().toString(36) + Array.from(r, (b) => (b % 36).toString(36)).join('');
}
