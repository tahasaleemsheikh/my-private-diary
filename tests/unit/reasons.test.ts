import { describe, expect, it } from 'vitest';
import { REASONS, isSpendReason, reasonOf, toggleReason } from '../../src/lib/reasons';

describe('spend reasons', () => {
  it('has the four reasons, each with a label, emoji and hint', () => {
    expect(REASONS.map((r) => r.value)).toEqual(['need', 'want', 'impulse', 'planned']);
    for (const r of REASONS) {
      expect(r.label).toBeTruthy();
      expect(r.emoji).toBeTruthy();
      expect(r.hint).toBeTruthy();
    }
  });

  it('looks reasons up and rejects unknown values', () => {
    expect(reasonOf('impulse')?.label).toBe('Impulse');
    expect(reasonOf(null)).toBeUndefined();
    expect(reasonOf('nope')).toBeUndefined();
    expect(isSpendReason('want')).toBe(true);
    expect(isSpendReason('nope')).toBe(false);
    expect(isSpendReason(3)).toBe(false);
  });

  it('tapping the chosen reason again clears it', () => {
    expect(toggleReason(null, 'need')).toBe('need');
    expect(toggleReason('need', 'want')).toBe('want');
    expect(toggleReason('want', 'want')).toBeNull();
  });
});
