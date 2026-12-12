const pad = (n: number) => String(n).padStart(2, '0');

/** Local date as YYYY-MM-DD */
export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(now = new Date()): string {
  return toDateStr(now);
}

export function nowTime(now = new Date()): string {
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** Parses YYYY-MM-DD as a local date (midday, so DST never shifts the day). */
export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

export function monthOf(s: string): string {
  return s.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1, 12);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Inclusive list of months from a to b (YYYY-MM). */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let m = from;
  while (m <= to && out.length < 600) {
    out.push(m);
    m = addMonths(m, 1);
  }
  return out;
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, opts);
const longFmt = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const mediumFmt = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const dayMonthFmt = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const monthFmt = fmt({ month: 'long', year: 'numeric' });
const monthShortFmt = fmt({ month: 'short' });
const weekdayShortFmt = fmt({ weekday: 'short' });
const weekdayLongFmt = fmt({ weekday: 'long' });

export const formatLong = (s: string) => longFmt.format(parseDate(s));
export const formatMedium = (s: string) => mediumFmt.format(parseDate(s));
export const formatDayMonth = (s: string) => dayMonthFmt.format(parseDate(s));
export const formatMonth = (month: string) => monthFmt.format(parseDate(month + '-01'));
export const formatMonthShort = (month: string) => monthShortFmt.format(parseDate(month + '-01'));
export const weekdayShort = (s: string) => weekdayShortFmt.format(parseDate(s));
export const weekdayLong = (s: string) => weekdayLongFmt.format(parseDate(s));

/** "Today", "Yesterday" or a short date. */
export function friendlyDate(s: string, today = todayStr()): string {
  if (s === today) return 'Today';
  if (s === addDays(today, -1)) return 'Yesterday';
  if (s.slice(0, 4) === today.slice(0, 4)) return formatDayMonth(s);
  return formatMedium(s);
}

export function timeAgo(ts: number, now = Date.now()): string {
  const sec = Math.round((now - ts) / 1000);
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} day${d === 1 ? '' : 's'} ago`;
  return formatMedium(toDateStr(new Date(ts)));
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Weekday names starting from weekStartsOn (0 = Sunday). */
export function weekdayNames(weekStartsOn: 0 | 1): string[] {
  // 2023-01-01 was a Sunday
  return Array.from({ length: 7 }, (_, i) => weekdayShort(addDays('2023-01-01', i + weekStartsOn)));
}

/** Cells for a month calendar grid; null = padding. */
export function monthGrid(month: string, weekStartsOn: 0 | 1): (string | null)[] {
  const first = parseDate(month + '-01');
  const lead = (first.getDay() - weekStartsOn + 7) % 7;
  const n = daysInMonth(month);
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= n; d++) cells.push(`${month}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}
