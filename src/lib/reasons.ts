import type { SpendReason } from './types';

export interface ReasonInfo {
  value: SpendReason;
  label: string;
  emoji: string;
  hint: string;
}

/** "Why did I buy it?" — the user's own reason for an expense. */
export const REASONS: ReasonInfo[] = [
  { value: 'need', label: 'Need', emoji: '🧺', hint: 'Essentials: food, bills, rent, medicine' },
  { value: 'want', label: 'Want', emoji: '🎁', hint: 'Nice to have, and I chose it' },
  { value: 'impulse', label: 'Impulse', emoji: '⚡', hint: 'Bought on the spot, not planned' },
  { value: 'planned', label: 'Planned', emoji: '📅', hint: 'Saved up or budgeted for it' },
];

const BY_VALUE = new Map(REASONS.map((r) => [r.value, r]));

export function reasonOf(value: string | null | undefined): ReasonInfo | undefined {
  return value ? BY_VALUE.get(value as SpendReason) : undefined;
}

export function isSpendReason(value: unknown): value is SpendReason {
  return typeof value === 'string' && BY_VALUE.has(value as SpendReason);
}

/** Tapping the selected reason again clears it. */
export function toggleReason(current: SpendReason | null, tapped: SpendReason): SpendReason | null {
  return current === tapped ? null : tapped;
}
