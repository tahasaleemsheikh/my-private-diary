export type Mood = 1 | 2 | 3 | 4 | 5;

export interface BaseRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Set when the item is in the trash. */
  deletedAt?: number | null;
}

export interface PhotoRef {
  id: string;
  w: number;
  h: number;
}

export interface Entry extends BaseRecord {
  kind: 'entry';
  journalId: string;
  /** Local calendar date, YYYY-MM-DD */
  date: string;
  /** Local time, HH:MM */
  time: string;
  title: string;
  body: string;
  mood: Mood | null;
  tags: string[];
  photos: PhotoRef[];
  favorite: boolean;
}

export interface Journal extends BaseRecord {
  kind: 'journal';
  name: string;
  color: string;
}

export type MoneyType = 'expense' | 'income';
export type PayMethod = 'cash' | 'card' | 'bank' | 'wallet';

export interface Expense extends BaseRecord {
  kind: 'expense';
  type: MoneyType;
  /** Integer amount in minor units (e.g. paisa / cents). */
  amount: number;
  categoryId: string;
  date: string;
  note: string;
  method: PayMethod | null;
  recurringId?: string | null;
}

export interface Recurring extends BaseRecord {
  kind: 'recurring';
  type: MoneyType;
  amount: number;
  categoryId: string;
  note: string;
  method: PayMethod | null;
  /** Day of month 1-31; clamped to the month's last day. */
  day: number;
  /** First month to generate, YYYY-MM */
  startMonth: string;
  /** Last month already generated, YYYY-MM, or '' */
  lastMonth: string;
  active: boolean;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Note extends BaseRecord {
  kind: 'note';
  title: string;
  body: string;
  pinned: boolean;
  color: NoteColor;
  checklist: ChecklistItem[] | null;
}

export type NoteColor = 'default' | 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

export interface Category {
  id: string;
  name: string;
  emoji: string;
  type: MoneyType;
}

export type ThemePref = 'system' | 'light' | 'dark';
export type Accent = 'indigo' | 'teal' | 'rose' | 'amber' | 'violet' | 'slate';

export interface Settings extends BaseRecord {
  kind: 'settings';
  name: string;
  currency: string;
  theme: ThemePref;
  accent: Accent;
  diaryFont: 'serif' | 'sans';
  textSize: 'small' | 'normal' | 'large';
  /** Minutes of inactivity before locking. 0 = lock as soon as the app is hidden. */
  autoLockMinutes: number;
  weekStartsOn: 0 | 1;
  defaultJournalId: string;
  categories: Category[];
  /** Monthly spending budget in minor units, or null. */
  monthlyBudget: number | null;
  /** Per-category monthly budgets in minor units. */
  categoryBudgets: Record<string, number>;
  /** Hide money amounts on the home screen (privacy when others can see). */
  hideAmounts: boolean;
}

export type AnyRecord = Entry | Journal | Expense | Recurring | Note | Settings;
export type Kind = AnyRecord['kind'];
