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

export interface AudioRef {
  id: string;
  /** Length in seconds */
  duration: number;
  mime: string;
}

export interface Place {
  lat: number;
  lon: number;
  /** e.g. "Lahore, Pakistan" */
  name?: string;
}

export interface Weather {
  tempC: number;
  /** WMO weather code (Open-Meteo) */
  code: number;
  label: string;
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
  /** Voice notes (optional; older entries do not have it). */
  audio?: AudioRef[];
  place?: Place | null;
  weather?: Weather | null;
}

export interface Journal extends BaseRecord {
  kind: 'journal';
  name: string;
  color: string;
}

export type MoneyType = 'expense' | 'income';
export type PayMethod = 'cash' | 'card' | 'bank' | 'wallet';

/** Why the money was spent: the user's own reason, used for impulse-spending insights. */
export type SpendReason = 'need' | 'want' | 'impulse' | 'planned';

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
  /** Wallet / account the money came from or went to. */
  walletId?: string | null;
  /** Receipt photos */
  photos?: PhotoRef[];
  /** Why it was spent (optional; expenses only). */
  reason?: SpendReason | null;
  /** Set when the row came from a bank statement import, to skip duplicates next time. */
  importKey?: string | null;
}

/** A place money is kept: cash, a bank account, a mobile wallet, a card. */
export interface Wallet extends BaseRecord {
  kind: 'wallet';
  name: string;
  emoji: string;
  /** Balance (minor units) before the first transaction recorded in the app. */
  openingBalance: number;
  archived: boolean;
}

/** Money moved between two wallets. Not counted as spending or income. */
export interface Transfer extends BaseRecord {
  kind: 'transfer';
  fromWalletId: string;
  toWalletId: string;
  amount: number;
  date: string;
  note: string;
}

export interface GoalContribution {
  id: string;
  date: string;
  /** Minor units; negative = withdrawal */
  amount: number;
}

/** A savings goal, e.g. "New bike". */
export interface Goal extends BaseRecord {
  kind: 'goal';
  name: string;
  emoji: string;
  target: number;
  /** YYYY-MM-DD or null */
  deadline: string | null;
  contributions: GoalContribution[];
  archived: boolean;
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
  /** Wallet the generated expenses use. */
  walletId?: string | null;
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
  /** Daily writing reminder (delivered by the sync server as a push notification). */
  reminder?: { enabled: boolean; time: string; days: number[] } | null;
  /** Default wallet for new expenses. */
  defaultWalletId?: string | null;
  /** Show bills due in the next N days on Home (0 = off). */
  billsAheadDays?: number;
}

export type AnyRecord = Entry | Journal | Expense | Recurring | Note | Settings | Wallet | Transfer | Goal;
export type Kind = AnyRecord['kind'];
