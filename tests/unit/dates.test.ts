import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  daysInMonth,
  friendlyDate,
  greeting,
  monthGrid,
  monthOf,
  monthRange,
  nowTime,
  parseDate,
  timeAgo,
  toDateStr,
  todayStr,
  weekdayNames,
} from '../../src/lib/dates';

describe('date strings', () => {
  it('formats local dates and times', () => {
    const d = new Date(2026, 0, 5, 7, 3);
    expect(toDateStr(d)).toBe('2026-01-05');
    expect(todayStr(d)).toBe('2026-01-05');
    expect(nowTime(d)).toBe('07:03');
  });

  it('parses back to the same local day', () => {
    for (const s of ['2026-01-01', '2026-03-29', '2026-10-25', '2028-02-29', '2026-12-31']) {
      expect(toDateStr(parseDate(s))).toBe(s);
    }
  });

  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('months', () => {
  it('adds months across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-05', -17)).toBe('2024-12');
    expect(addMonths('2026-05', 0)).toBe('2026-05');
  });

  it('knows month lengths', () => {
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2026-04')).toBe(30);
    expect(daysInMonth('2026-12')).toBe(31);
  });

  it('lists a range of months', () => {
    expect(monthRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthRange('2026-05', '2026-05')).toEqual(['2026-05']);
    expect(monthRange('2026-06', '2026-05')).toEqual([]);
  });

  it('takes the month from a date', () => {
    expect(monthOf('2026-12-12')).toBe('2026-12');
  });
});

describe('monthGrid', () => {
  // 1 December 2026 is a Tuesday.
  it('pads the start for weeks starting on Monday', () => {
    const cells = monthGrid('2026-12', 1);
    expect(cells[0]).toBeNull();
    expect(cells[1]).toBe('2026-12-01');
    expect(cells.length % 7).toBe(0);
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(cells.filter(Boolean).at(-1)).toBe('2026-12-31');
  });

  it('pads the start for weeks starting on Sunday', () => {
    const cells = monthGrid('2026-12', 0);
    expect(cells.slice(0, 3)).toEqual([null, null, '2026-12-01']);
    expect(cells.length % 7).toBe(0);
  });

  it('has no padding when the month starts on the first weekday', () => {
    // 1 February 2026 is a Sunday.
    expect(monthGrid('2026-02', 0)[0]).toBe('2026-02-01');
    expect(monthGrid('2026-02', 1).slice(0, 7)).toEqual([null, null, null, null, null, null, '2026-02-01']);
  });
});

describe('friendly text', () => {
  it('says Today and Yesterday', () => {
    expect(friendlyDate('2026-12-12', '2026-12-12')).toBe('Today');
    expect(friendlyDate('2026-12-11', '2026-12-12')).toBe('Yesterday');
    expect(friendlyDate('2026-12-01', '2026-12-12')).not.toMatch(/2026/);
    expect(friendlyDate('2025-12-01', '2026-12-12')).toMatch(/2025/);
  });

  it('describes time ago', () => {
    const now = 1_000_000_000_000;
    expect(timeAgo(now - 10_000, now)).toBe('just now');
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(timeAgo(now - 86_400_000, now)).toBe('1 day ago');
    expect(timeAgo(now - 3 * 86_400_000, now)).toBe('3 days ago');
  });

  it('greets by time of day', () => {
    expect(greeting(new Date(2026, 0, 1, 8))).toBe('Good morning');
    expect(greeting(new Date(2026, 0, 1, 13))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 0, 1, 20))).toBe('Good evening');
    expect(greeting(new Date(2026, 0, 1, 2))).toBe('Good night');
  });

  it('names 7 weekdays starting on the chosen day', () => {
    const mon = weekdayNames(1);
    const sun = weekdayNames(0);
    expect(mon).toHaveLength(7);
    expect(sun[1]).toBe(mon[0]);
    expect(sun[0]).toBe(mon[6]);
  });
});
