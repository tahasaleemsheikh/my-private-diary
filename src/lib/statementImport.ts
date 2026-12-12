/**
 * Bank statement import: reads a CSV export from a bank or wallet app and turns it into
 * transactions. Everything here is pure and runs on the device; nothing is uploaded.
 */
import { currencyDigits } from './money';
import type { Category, Expense, MoneyType } from './types';

// ---------------------------------------------------------------------------
// CSV

export type Delimiter = ',' | ';' | '\t' | '|';
const DELIMITERS: Delimiter[] = [',', ';', '\t', '|'];

/** Splits CSV text into rows of cells. Handles quotes, "" escapes, CRLF and a BOM. */
export function parseCsv(text: string, delimiter: Delimiter = detectDelimiter(text)): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  // Drop rows that are completely empty.
  return rows.filter((r) => r.some((c) => c !== ''));
}

/** Picks the delimiter that splits the most lines into the same number (> 1) of columns. */
export function detectDelimiter(text: string): Delimiter {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 40);
  let best: Delimiter = ',';
  let bestScore = -1;
  for (const d of DELIMITERS) {
    const counts = lines.map((l) => countOutsideQuotes(l, d));
    const freq = new Map<number, number>();
    for (const c of counts) if (c > 0) freq.set(c, (freq.get(c) ?? 0) + 1);
    // Score: how many lines share the most common column count, weighted by the count.
    let score = 0;
    for (const [c, n] of freq) score = Math.max(score, n * 1000 + c);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function countOutsideQuotes(line: string, d: string): number {
  let n = 0;
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === d && !q) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Columns

export interface ColumnMap {
  date: number;
  /** -1 when there is no description column */
  description: number;
  /** A single signed amount column (negative = money out) */
  amount: number;
  /** Separate money-out / money-in columns */
  debit: number;
  credit: number;
  /** A "Dr/Cr" or "Type" column that says which way the money went */
  direction: number;
}

export const NO_COLUMN = -1;
export const EMPTY_MAP: ColumnMap = { date: -1, description: -1, amount: -1, debit: -1, credit: -1, direction: -1 };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();

type Field = keyof ColumnMap;

/** Header patterns per field, best first. Tested against a normalised header. */
const HEADER_RULES: Record<Field, RegExp[]> = {
  date: [
    /^(transaction|txn|trans|posting|post|booking|tran) date\b/,
    /^date\b/,
    /\bdate\b(?!.*\bvalue\b)/,
    /^value date\b/,
    /\bdate\b/,
  ],
  description: [
    /^(description|narration|narrative|details|transaction details|particulars|remarks|memo|payee|beneficiary)\b/,
    /\b(description|narration|details|particulars|remarks|memo)\b/,
    /^(reference|ref|purpose)\b/,
  ],
  direction: [/^(dr ?\/ ?cr|cr ?\/ ?dr|debit ?\/ ?credit|credit ?\/ ?debit|type|txn type|transaction type|dr cr|cr dr)$/],
  debit: [/^(debit|debits|withdrawal|withdrawals|dr|paid out|money out|out|debit amount|withdrawal amount|amount debited)\b/],
  credit: [/^(credit|credits|deposit|deposits|cr|paid in|money in|in|credit amount|deposit amount|amount credited)\b/],
  amount: [/^(amount|transaction amount|txn amount|amt)\b/, /\bamount\b/],
};

/** Finds which columns hold what, from header names. */
export function mapColumns(header: string[]): ColumnMap {
  const names = header.map(norm);
  const map: ColumnMap = { ...EMPTY_MAP };
  const used = new Set<number>();
  const order: Field[] = ['date', 'direction', 'debit', 'credit', 'amount', 'description'];
  for (const field of order) {
    for (const re of HEADER_RULES[field]) {
      const i = names.findIndex((n, idx) => !used.has(idx) && n !== '' && !/\bbalance\b/.test(n) && re.test(n));
      if (i >= 0) {
        map[field] = i;
        used.add(i);
        break;
      }
    }
  }
  return map;
}

export function isUsableMap(m: ColumnMap): boolean {
  return m.date >= 0 && (m.amount >= 0 || m.debit >= 0 || m.credit >= 0);
}

/** Banks put account details above the table: find the real header row (searches the first 40 rows). */
export function findHeader(rows: string[][]): { index: number; map: ColumnMap } | null {
  let best: { index: number; map: ColumnMap; score: number } | null = null;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const map = mapColumns(rows[i]);
    if (!isUsableMap(map)) continue;
    const score = Object.values(map).filter((v) => v >= 0).length;
    if (!best || score > best.score) best = { index: i, map, score };
  }
  return best ? { index: best.index, map: best.map } : null;
}

// ---------------------------------------------------------------------------
// Dates

export type DateOrder = 'dmy' | 'mdy';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function monthFromName(s: string): number {
  const i = MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  return i < 0 ? 0 : i + 1;
}

function fullYear(y: string): number {
  const n = Number(y);
  return y.length <= 2 ? 2000 + n : n;
}

function build(y: number, m: number, d: number): string | null {
  if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1)) return null;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > days) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const ISO_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[\sT])/;
const NUM_RE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:$|\s)/;
const DMONY_RE = /^(\d{1,2})[-\s/.]+([A-Za-z]{3,9})[-\s/.,]+(\d{2}|\d{4})(?:$|\s)/;
const MONDY_RE = /^([A-Za-z]{3,9})[-\s/.]+(\d{1,2})(?:st|nd|rd|th)?[-\s/.,]+(\d{2}|\d{4})(?:$|\s)/;

/** Parses a statement date to YYYY-MM-DD. `order` only matters for 05/06/2026-style dates. */
export function parseStatementDate(raw: string, order: DateOrder = 'dmy'): string | null {
  const s = raw.trim();
  let m = ISO_RE.exec(s);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  m = NUM_RE.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = fullYear(m[3]);
    return order === 'dmy' ? build(y, b, a) : build(y, a, b);
  }
  m = DMONY_RE.exec(s);
  if (m) return build(fullYear(m[3]), monthFromName(m[2]), Number(m[1]));
  m = MONDY_RE.exec(s);
  if (m) return build(fullYear(m[3]), monthFromName(m[1]), Number(m[2]));
  return null;
}

/** Day-first or month-first, judged from the data. Ambiguous when every date would work both ways. */
export function detectDateOrder(values: string[]): { order: DateOrder; ambiguous: boolean } {
  let dayFirst = false;
  let monthFirst = false;
  let numeric = 0;
  for (const v of values) {
    const m = NUM_RE.exec(v.trim());
    if (!m) continue;
    numeric++;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (dayFirst && !monthFirst) return { order: 'dmy', ambiguous: false };
  if (monthFirst && !dayFirst) return { order: 'mdy', ambiguous: false };
  return { order: 'dmy', ambiguous: numeric > 0 && !dayFirst && !monthFirst };
}

// ---------------------------------------------------------------------------
// Amounts

/**
 * Parses a statement amount into signed minor units (negative = money out).
 * Accepts "Rs 1,234.50", "PKR 1,23,456", "(500.00)", "-500", "500-", "1,234.50 DR", "€ 1.234,50".
 * Returns null for an empty or unreadable cell.
 */
export function parseStatementAmount(raw: string, currency: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/dr\.?$/i.test(s)) {
    negative = true;
    s = s.replace(/dr\.?$/i, '');
  } else if (/cr\.?$/i.test(s)) {
    s = s.replace(/cr\.?$/i, '');
  }
  if (/^\(.*\)$/.test(s.trim())) {
    negative = true;
    s = s.trim().slice(1, -1);
  }
  // Currency words and symbols.
  s = s.replace(/[A-Za-z$€£¥₹₨﷼]+\.?/g, '').replace(/\s+/g, '');
  if (s.startsWith('-') || s.startsWith('−')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  } else if (s.startsWith('+')) s = s.slice(1);
  if (!/^[\d.,']+$/.test(s) || !/\d/.test(s)) return null;
  s = s.replace(/'/g, '');

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let numeric: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // Both: whichever comes last is the decimal mark.
    numeric = lastDot > lastComma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (lastComma >= 0) {
    const tail = s.length - lastComma - 1;
    numeric = tail === 3 || s.split(',').length > 2 ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if ((s.match(/\./g) ?? []).length > 1) {
    numeric = s.replace(/\./g, ''); // 1.234.567
  } else numeric = s;

  const value = Number(numeric);
  if (!Number.isFinite(value)) return null;
  const minor = Math.round(value * 10 ** currencyDigits(currency));
  if (Math.abs(minor) > 1e15) return null;
  return negative ? -minor : minor;
}

// ---------------------------------------------------------------------------
// Categories

interface CategoryRule {
  type: MoneyType;
  words: string[];
  /** Preferred built-in category id, then a name pattern for custom categories */
  id: string;
  name: RegExp;
}

const RULES: CategoryRule[] = [
  // Bank charges first, so "annual fee" is not read as school fees.
  { type: 'expense', id: 'cat-bills', name: /bill|utilit|charge/i, words: ['bank charges', 'service charges', 'service charge', 'sms charges', 'sms alert', 'annual fee', 'card fee', 'withholding tax', 'excise duty', 'wht'] },
  { type: 'expense', id: 'cat-food', name: /food|dining|restaurant|eat/i, words: ['foodpanda', 'food panda', 'restaurant', 'cafe', 'kfc', 'mcdonald', 'mcdonalds', 'pizza', 'burger', 'bakery', 'dining', 'cheezious', 'hardees', 'subway', 'starbucks', 'dominos', 'biryani', 'food'] },
  { type: 'expense', id: 'cat-groceries', name: /grocer|supermarket/i, words: ['grocery', 'groceries', 'imtiaz', 'carrefour', 'metro cash', 'chase up', 'al fatah', 'al-fatah', 'naheed', 'supermarket', 'hyperstar', 'mart'] },
  { type: 'expense', id: 'cat-fuel', name: /fuel|petrol|gas station/i, words: ['fuel', 'petrol', 'diesel', 'pso', 'shell', 'total parco', 'attock petroleum', 'cng', 'filling station'] },
  { type: 'expense', id: 'cat-transport', name: /transport|travel|taxi|ride/i, words: ['uber', 'careem', 'indrive', 'bykea', 'yango', 'taxi', 'metro bus', 'rickshaw', 'parking', 'toll', 'motorway', 'm-tag', 'mtag'] },
  { type: 'expense', id: 'cat-mobile', name: /mobile|internet|phone/i, words: ['ptcl', 'jazz', 'zong', 'telenor', 'ufone', 'nayatel', 'stormfiber', 'storm fiber', 'internet', 'broadband', 'mobile load', 'top up', 'topup', 'recharge', 'easyload'] },
  { type: 'expense', id: 'cat-bills', name: /bill|utilit/i, words: ['k-electric', 'k electric', 'kelectric', 'lesco', 'iesco', 'mepco', 'fesco', 'pesco', 'gepco', 'hesco', 'sepco', 'qesco', 'sui gas', 'ssgc', 'sngpl', 'wasa', 'electricity', 'water bill', 'gas bill', 'utility', 'bill payment', 'bill'] },
  { type: 'expense', id: 'cat-rent', name: /rent|housing/i, words: ['rent', 'landlord'] },
  { type: 'expense', id: 'cat-shopping', name: /shop|cloth/i, words: ['daraz', 'amazon', 'aliexpress', 'temu', 'shopping', 'mall', 'khaadi', 'gul ahmed', 'outfitters', 'sapphire', 'bata', 'clothing'] },
  { type: 'expense', id: 'cat-health', name: /health|medic|pharm/i, words: ['pharmacy', 'chemist', 'hospital', 'clinic', 'doctor', 'medical', 'medicine', 'dvago', 'chughtai', 'laboratory', 'lab test'] },
  { type: 'expense', id: 'cat-education', name: /educat|school|study/i, words: ['school', 'college', 'university', 'tuition', 'academy', 'course', 'udemy', 'coursera', 'books', 'fees', 'fee'] },
  { type: 'expense', id: 'cat-fun', name: /entertain|fun|leisure/i, words: ['netflix', 'spotify', 'youtube premium', 'cinema', 'cinepax', 'nueplex', 'steam', 'playstation', 'xbox'] },
  { type: 'expense', id: 'cat-travel', name: /travel|trip|holiday/i, words: ['pia', 'airblue', 'serene air', 'airsial', 'airline', 'airways', 'hotel', 'booking.com', 'airbnb', 'daewoo', 'faisal movers'] },
  { type: 'expense', id: 'cat-gifts', name: /gift|charit|donat/i, words: ['donation', 'charity', 'zakat', 'sadqa', 'sadaqah', 'edhi', 'shaukat khanum', 'gift'] },
  { type: 'income', id: 'inc-salary', name: /salary|wage|pay/i, words: ['salary', 'payroll', 'wages', 'sal credit', 'stipend'] },
  { type: 'income', id: 'inc-freelance', name: /freelanc/i, words: ['upwork', 'fiverr', 'payoneer', 'freelance', 'toptal'] },
  { type: 'income', id: 'inc-business', name: /business|sales/i, words: ['sales', 'invoice', 'business'] },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RULE_RES = RULES.map((r) => ({
  rule: r,
  re: new RegExp(`(^|[^a-z0-9])(${r.words.map(escapeRe).join('|')})($|[^a-z0-9])`, 'i'),
}));

function resolveCategory(rule: CategoryRule, categories: Category[]): string | null {
  const own = categories.filter((c) => c.type === rule.type);
  return own.find((c) => c.id === rule.id)?.id ?? own.find((c) => rule.name.test(c.name))?.id ?? null;
}

/** The user's catch-all category for a type ("Other"), or their first one. */
export function defaultCategoryId(type: MoneyType, categories: Category[]): string | null {
  const own = categories.filter((c) => c.type === type);
  const id = type === 'income' ? 'inc-other' : 'cat-other';
  return own.find((c) => c.id === id)?.id ?? own.find((c) => /^other/i.test(c.name))?.id ?? own[0]?.id ?? null;
}

/** Money moved between accounts or taken out as cash: the user decides the category. */
const TRANSFER_RE = /(^|[^a-z0-9])(ibft|raast|funds? transfer|transfer (to|from)|inter bank|jazz ?cash|easy ?paisa|sadapay|nayapay|atm|cash withdrawal)($|[^a-z0-9])/i;

/** Guesses a category from the description. Null when nothing matches. */
export function guessCategory(description: string, type: MoneyType, categories: Category[]): string | null {
  if (type === 'expense' && TRANSFER_RE.test(description)) return null;
  for (const { rule, re } of RULE_RES) {
    if (rule.type !== type || !re.test(description)) continue;
    const id = resolveCategory(rule, categories);
    if (id) return id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Duplicates

function fnv1a(s: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export const normalizeDescription = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Stable id for a statement line, so importing the same file twice adds nothing new. */
export function importKeyFor(date: string, signedAmount: number, description: string, occurrence: number): string {
  const base = `${date}|${signedAmount}|${normalizeDescription(description)}|${occurrence}`;
  return 'imp-' + fnv1a(base, 0x811c9dc5) + fnv1a(base, 0x01000193 ^ 0x5bd1e995);
}

// ---------------------------------------------------------------------------
// Whole statement

export interface StatementRow {
  /** Row number in the table, counting from 1 (blank lines are not counted) */
  line: number;
  date: string;
  description: string;
  /** Positive minor units */
  amount: number;
  type: MoneyType;
  importKey: string;
  /** Guessed category, or the default one */
  categoryId: string | null;
  guessed: boolean;
  duplicate: boolean;
}

export interface ExtractOptions {
  currency: string;
  categories: Category[];
  /** importKeys already in the diary */
  existingKeys?: Set<string>;
  order?: DateOrder;
}

export interface ExtractResult {
  rows: StatementRow[];
  /** Lines below the header that were not transactions (totals, opening balance, blank amounts) */
  skipped: number;
}

const DIRECTION_OUT = /^(dr|debit|d|withdrawal|out|paid out|-)\.?$/i;
const DIRECTION_IN = /^(cr|credit|c|deposit|in|paid in|\+)\.?$/i;

export function extractRows(table: string[][], headerIndex: number, map: ColumnMap, opts: ExtractOptions): ExtractResult {
  const order = opts.order ?? 'dmy';
  const rows: StatementRow[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');

  for (let i = headerIndex + 1; i < table.length; i++) {
    const r = table[i];
    const date = parseStatementDate(cell(r, map.date), order);
    let signed: number | null = null;
    if (map.debit >= 0 || map.credit >= 0) {
      const out = parseStatementAmount(cell(r, map.debit), opts.currency);
      const inn = parseStatementAmount(cell(r, map.credit), opts.currency);
      if (out) signed = -Math.abs(out);
      else if (inn) signed = Math.abs(inn);
    }
    if (signed === null && map.amount >= 0) {
      signed = parseStatementAmount(cell(r, map.amount), opts.currency);
      const dir = cell(r, map.direction);
      if (signed !== null && dir) {
        if (DIRECTION_OUT.test(dir)) signed = -Math.abs(signed);
        else if (DIRECTION_IN.test(dir)) signed = Math.abs(signed);
      }
    }
    if (!date || !signed) {
      skipped++;
      continue;
    }
    const description = cell(r, map.description).replace(/\s+/g, ' ');
    const type: MoneyType = signed < 0 ? 'expense' : 'income';
    const sig = `${date}|${signed}|${normalizeDescription(description)}`;
    const occurrence = seen.get(sig) ?? 0;
    seen.set(sig, occurrence + 1);
    const importKey = importKeyFor(date, signed, description, occurrence);
    const guess = guessCategory(description, type, opts.categories);
    rows.push({
      line: i + 1,
      date,
      description,
      amount: Math.abs(signed),
      type,
      importKey,
      categoryId: guess ?? defaultCategoryId(type, opts.categories),
      guessed: guess !== null,
      duplicate: opts.existingKeys?.has(importKey) ?? false,
    });
  }
  return { rows, skipped };
}

export interface Analysis {
  table: string[][];
  delimiter: Delimiter;
  /** Index of the header row in `table`, or -1 when none was recognised */
  headerIndex: number;
  map: ColumnMap;
  order: DateOrder;
  ambiguousOrder: boolean;
}

/** Reads the file and works out the layout. The UI can then change the mapping or date order. */
export function analyzeStatement(text: string): Analysis {
  const delimiter = detectDelimiter(text);
  const table = parseCsv(text, delimiter);
  const found = findHeader(table);
  const headerIndex = found?.index ?? -1;
  const map = found?.map ?? { ...EMPTY_MAP };
  const dates = map.date >= 0 ? table.slice(headerIndex + 1).map((r) => r[map.date] ?? '') : [];
  const { order, ambiguous } = detectDateOrder(dates);
  return { table, delimiter, headerIndex, map, order, ambiguousOrder: ambiguous };
}

/** importKeys of transactions already in the diary. */
export function existingImportKeys(expenses: Pick<Expense, 'importKey'>[]): Set<string> {
  return new Set(expenses.map((x) => x.importKey).filter((k): k is string => !!k));
}

/** The longest description a transaction note takes. */
export const NOTE_MAX = 200;
