import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '../../src/lib/defaults';
import {
  analyzeStatement,
  defaultCategoryId,
  detectDateOrder,
  detectDelimiter,
  existingImportKeys,
  extractRows,
  findHeader,
  guessCategory,
  importKeyFor,
  mapColumns,
  parseCsv,
  parseStatementAmount,
  parseStatementDate,
} from '../../src/lib/statementImport';
import type { Category } from '../../src/lib/types';

const cats = DEFAULT_CATEGORIES;

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas inside quotes, CRLF, BOM and blank lines', () => {
    const text = '﻿Date,Description,Amount\r\n05/12/2026,"Lunch, with ""Ali""",-1200\r\n\r\n06/12/2026,Salary,50000\r\n';
    expect(parseCsv(text)).toEqual([
      ['Date', 'Description', 'Amount'],
      ['05/12/2026', 'Lunch, with "Ali"', '-1200'],
      ['06/12/2026', 'Salary', '50000'],
    ]);
  });

  it('keeps a newline inside a quoted cell', () => {
    expect(parseCsv('a,"line1\nline2",c')).toEqual([['a', 'line1\nline2', 'c']]);
  });

  it('works without a trailing newline and with semicolons and tabs', () => {
    expect(parseCsv('a;b\n1;2', ';')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a\tb\n1\t2', '\t')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('detectDelimiter', () => {
  it('finds comma, semicolon, tab and pipe', () => {
    expect(detectDelimiter('Date,Desc,Amount\n1,2,3\n4,5,6')).toBe(',');
    expect(detectDelimiter('Date;Desc;Amount\n01.12.2026;Shop, big;1,50\n02.12.2026;x;2')).toBe(';');
    expect(detectDelimiter('Date\tDesc\tAmount\n1\t2\t3')).toBe('\t');
    expect(detectDelimiter('Date|Desc|Amount\n1|2|3')).toBe('|');
  });

  it('ignores commas inside quotes', () => {
    expect(detectDelimiter('Date;Desc;Amount\n1;"a, b, c, d";3\n4;"e, f";6')).toBe(';');
  });
});

describe('mapColumns and findHeader', () => {
  it('maps common header names and ignores balance', () => {
    const m = mapColumns(['Txn Date', 'Value Date', 'Narration', 'Withdrawal (Dr)', 'Deposit (Cr)', 'Balance']);
    expect(m).toMatchObject({ date: 0, description: 2, debit: 3, credit: 4, amount: -1 });
  });

  it('maps a single amount column and a Dr/Cr direction column', () => {
    const m = mapColumns(['Date', 'Details', 'Amount (PKR)', 'Dr/Cr', 'Running Balance']);
    expect(m).toMatchObject({ date: 0, description: 1, amount: 2, direction: 3, debit: -1, credit: -1 });
  });

  it('prefers the transaction date over the value date', () => {
    expect(mapColumns(['Value Date', 'Transaction Date', 'Particulars', 'Debit', 'Credit']).date).toBe(1);
  });

  it('skips account details above the real header', () => {
    const rows = parseCsv(
      [
        'Account Statement',
        'Account Title,Taha',
        'Account No,0123-4567',
        'Period,01-Dec-2026 to 31-Dec-2026',
        '',
        'Posting Date,Description,Debit,Credit,Balance',
        '01-Dec-2026,Opening balance,,,10000',
        '02-Dec-2026,FOODPANDA ORDER,850,,9150',
      ].join('\n'),
    );
    const h = findHeader(rows);
    expect(h?.index).toBe(4);
    expect(h?.map).toMatchObject({ date: 0, description: 1, debit: 2, credit: 3 });
  });

  it('returns null when there is no usable header', () => {
    expect(findHeader([['a', 'b'], ['1', '2']])).toBeNull();
  });
});

describe('parseStatementDate', () => {
  it.each([
    ['2026-12-05', 'dmy', '2026-12-05'],
    ['2026/12/05 10:30', 'dmy', '2026-12-05'],
    ['2026-12-05T10:30:00', 'dmy', '2026-12-05'],
    ['05/12/2026', 'dmy', '2026-12-05'],
    ['05/12/2026', 'mdy', '2026-05-12'],
    ['5-12-2026', 'dmy', '2026-12-05'],
    ['05.12.2026', 'dmy', '2026-12-05'],
    ['05/12/26', 'dmy', '2026-12-05'],
    ['05-Dec-2026', 'dmy', '2026-12-05'],
    ['5 December 2026', 'mdy', '2026-12-05'],
    ['05 Dec, 2026', 'dmy', '2026-12-05'],
    ['Dec 5, 2026', 'dmy', '2026-12-05'],
    ['December 25th 2026', 'dmy', '2026-12-25'],
  ] as const)('%s (%s) → %s', (raw, order, want) => {
    expect(parseStatementDate(raw, order)).toBe(want);
  });

  it('rejects impossible and non-dates', () => {
    expect(parseStatementDate('31/02/2026')).toBeNull();
    expect(parseStatementDate('13/13/2026')).toBeNull();
    expect(parseStatementDate('Opening balance')).toBeNull();
    expect(parseStatementDate('')).toBeNull();
    expect(parseStatementDate('05-Foo-2026')).toBeNull();
  });
});

describe('detectDateOrder', () => {
  it('sees day-first when a first part is over 12', () => {
    expect(detectDateOrder(['01/02/2026', '25/02/2026'])).toEqual({ order: 'dmy', ambiguous: false });
  });
  it('sees month-first when a second part is over 12', () => {
    expect(detectDateOrder(['01/02/2026', '02/25/2026'])).toEqual({ order: 'mdy', ambiguous: false });
  });
  it('is ambiguous when every date works both ways', () => {
    expect(detectDateOrder(['01/02/2026', '03/04/2026'])).toEqual({ order: 'dmy', ambiguous: true });
  });
  it('is not ambiguous for ISO or month-name dates', () => {
    expect(detectDateOrder(['2026-01-02', '05-Dec-2026'])).toEqual({ order: 'dmy', ambiguous: false });
  });
});

describe('parseStatementAmount', () => {
  it.each([
    ['1,234', 'PKR', 1234],
    ['Rs 1,234', 'PKR', 1234],
    ['Rs. 1,234.60', 'PKR', 1235],
    ['PKR 1,23,456', 'PKR', 123456],
    ['-500', 'PKR', -500],
    ['−500', 'PKR', -500],
    ['500-', 'PKR', -500],
    ['(500.00)', 'PKR', -500],
    ['1,234.50 DR', 'USD', -123450],
    ['1,234.50Cr', 'USD', 123450],
    ['+75.5', 'USD', 7550],
    ['$1,000.25', 'USD', 100025],
    ['€ 1.234,50', 'EUR', 123450],
    ['12,5', 'EUR', 1250],
    ['1.234.567', 'EUR', 123456700],
    ['0.125', 'KWD', 125],
  ] as const)('%s (%s) → %d', (raw, cur, want) => {
    expect(parseStatementAmount(raw, cur)).toBe(want);
  });

  it('returns null for empty and unreadable cells', () => {
    expect(parseStatementAmount('', 'PKR')).toBeNull();
    expect(parseStatementAmount('-', 'PKR')).toBeNull();
    expect(parseStatementAmount('n/a', 'PKR')).toBeNull();
    expect(parseStatementAmount('12-34', 'PKR')).toBeNull();
  });
});

describe('guessCategory', () => {
  it.each([
    ['FOODPANDA ORDER 12345', 'expense', 'cat-food'],
    ['POS PURCHASE SHELL PETROLEUM', 'expense', 'cat-fuel'],
    ['PSO Gulberg', 'expense', 'cat-fuel'],
    ['CAREEM RIDE', 'expense', 'cat-transport'],
    ['K-ELECTRIC BILL PAYMENT', 'expense', 'cat-bills'],
    ['SUI GAS SSGC', 'expense', 'cat-bills'],
    ['PTCL broadband', 'expense', 'cat-mobile'],
    ['DARAZ.PK', 'expense', 'cat-shopping'],
    ['DVAGO pharmacy', 'expense', 'cat-health'],
    ['Beaconhouse School fee', 'expense', 'cat-education'],
    ['Annual fee debit card', 'expense', 'cat-bills'],
    ['NETFLIX.COM', 'expense', 'cat-fun'],
    ['Imtiaz Super Market', 'expense', 'cat-groceries'],
    ['Salary for December', 'income', 'inc-salary'],
    ['PAYONEER TRANSFER', 'income', 'inc-freelance'],
  ] as const)('%s → %s', (desc, type, want) => {
    expect(guessCategory(desc, type, cats)).toBe(want);
  });

  it('matches whole words only', () => {
    expect(guessCategory('PSORIASIS CREAM', 'expense', cats)).toBeNull();
    expect(guessCategory('Smart watch', 'expense', cats)).toBeNull();
  });

  it('leaves transfers and cash withdrawals for the user', () => {
    expect(guessCategory('IBFT to Ali', 'expense', cats)).toBeNull();
    expect(guessCategory('JazzCash transfer', 'expense', cats)).toBeNull();
    expect(guessCategory('ATM CASH WITHDRAWAL', 'expense', cats)).toBeNull();
  });

  it('does not use a rule of the other type', () => {
    expect(guessCategory('Salary', 'expense', cats)).toBeNull();
    expect(guessCategory('Foodpanda refund', 'income', cats)).toBeNull();
  });

  it('maps onto custom category names when the built-in id is missing', () => {
    const custom: Category[] = [
      { id: 'c1', name: 'Eating out', emoji: '🍽️', type: 'expense' },
      { id: 'c2', name: 'Petrol', emoji: '⛽', type: 'expense' },
      { id: 'c3', name: 'Misc', emoji: '📦', type: 'expense' },
    ];
    expect(guessCategory('KFC Clifton', 'expense', custom)).toBe('c1');
    expect(guessCategory('Shell station', 'expense', custom)).toBe('c2');
    expect(guessCategory('Daraz', 'expense', custom)).toBeNull();
  });
});

describe('defaultCategoryId', () => {
  it('uses Other for each type, or a category named Other, or the first one', () => {
    expect(defaultCategoryId('expense', cats)).toBe('cat-other');
    expect(defaultCategoryId('income', cats)).toBe('inc-other');
    const custom: Category[] = [
      { id: 'a', name: 'Food', emoji: '', type: 'expense' },
      { id: 'b', name: 'Other stuff', emoji: '', type: 'expense' },
    ];
    expect(defaultCategoryId('expense', custom)).toBe('b');
    expect(defaultCategoryId('expense', custom.slice(0, 1))).toBe('a');
    expect(defaultCategoryId('income', custom)).toBeNull();
  });
});

describe('importKeyFor', () => {
  it('is stable, ignores case and punctuation, and differs by occurrence', () => {
    const a = importKeyFor('2026-12-05', -850, 'FOODPANDA  Order #1', 0);
    expect(a).toMatch(/^imp-[0-9a-f]{16}$/);
    expect(importKeyFor('2026-12-05', -850, 'foodpanda order 1', 0)).toBe(a);
    expect(importKeyFor('2026-12-05', -850, 'foodpanda order 1', 1)).not.toBe(a);
    expect(importKeyFor('2026-12-05', 850, 'foodpanda order 1', 0)).not.toBe(a);
    expect(importKeyFor('2026-12-06', -850, 'foodpanda order 1', 0)).not.toBe(a);
  });
});

const HBL_LIKE = [
  'Statement of Account',
  'Customer,Taha',
  '',
  'Transaction Date,Value Date,Description,Debit,Credit,Balance',
  '01/12/2026,01/12/2026,Opening Balance,,,"10,000.00"',
  '02/12/2026,02/12/2026,FOODPANDA ORDER,850.00,,"9,150.00"',
  '02/12/2026,02/12/2026,FOODPANDA ORDER,850.00,,"8,300.00"',
  '15/12/2026,15/12/2026,SALARY DEC,,"150,000.00","158,300.00"',
  '20/12/2026,20/12/2026,K-Electric bill,"4,200.50",,"154,099.50"',
  ',,Closing Balance,,,"154,099.50"',
].join('\r\n');

describe('analyzeStatement + extractRows', () => {
  it('reads a debit/credit statement with junk lines, totals and repeated rows', () => {
    const a = analyzeStatement(HBL_LIKE);
    expect(a.delimiter).toBe(',');
    expect(a.headerIndex).toBe(2);
    expect(a.order).toBe('dmy');
    expect(a.ambiguousOrder).toBe(false);
    const { rows, skipped } = extractRows(a.table, a.headerIndex, a.map, { currency: 'PKR', categories: cats, order: a.order });
    expect(skipped).toBe(2); // opening and closing balance
    expect(rows.map((r) => [r.date, r.type, r.amount, r.categoryId])).toEqual([
      ['2026-12-02', 'expense', 850, 'cat-food'],
      ['2026-12-02', 'expense', 850, 'cat-food'],
      ['2026-12-15', 'income', 150000, 'inc-salary'],
      ['2026-12-20', 'expense', 4201, 'cat-bills'],
    ]);
    // The same order twice is two transactions, with different keys.
    expect(rows[0].importKey).not.toBe(rows[1].importKey);
    expect(rows.every((r) => !r.duplicate)).toBe(true);
    expect(rows[0].guessed).toBe(true);
  });

  it('marks rows already imported as duplicates on a second import', () => {
    const a = analyzeStatement(HBL_LIKE);
    const first = extractRows(a.table, a.headerIndex, a.map, { currency: 'PKR', categories: cats });
    const existing = existingImportKeys([{ importKey: first.rows[0].importKey }, { importKey: first.rows[2].importKey }, {}]);
    const again = extractRows(a.table, a.headerIndex, a.map, { currency: 'PKR', categories: cats, existingKeys: existing });
    expect(again.rows.map((r) => r.duplicate)).toEqual([true, false, true, false]);
  });

  it('reads a signed amount column with semicolons and decimal commas', () => {
    const text = 'Buchungstag;Verwendungszweck;Betrag\n';
    // Unknown German headers: no header found, the UI asks for the columns.
    expect(analyzeStatement(text).headerIndex).toBe(-1);

    const csv = 'Date;Description;Amount\n2026-12-01;Supermarket;-45,90\n2026-12-02;Refund;12,00\n2026-12-03;Nothing;0,00';
    const a = analyzeStatement(csv);
    expect(a.delimiter).toBe(';');
    const { rows, skipped } = extractRows(a.table, a.headerIndex, a.map, { currency: 'EUR', categories: cats });
    expect(rows.map((r) => [r.type, r.amount])).toEqual([
      ['expense', 4590],
      ['income', 1200],
    ]);
    expect(skipped).toBe(1);
  });

  it('uses a Dr/Cr column for the direction of an unsigned amount', () => {
    const csv = 'Date,Details,Amount,Dr/Cr\n05-Dec-2026,Careem,450,DR\n06-Dec-2026,Upwork,"20,000",CR';
    const a = analyzeStatement(csv);
    const { rows } = extractRows(a.table, a.headerIndex, a.map, { currency: 'PKR', categories: cats });
    expect(rows.map((r) => [r.date, r.type, r.amount, r.categoryId])).toEqual([
      ['2026-12-05', 'expense', 450, 'cat-transport'],
      ['2026-12-06', 'income', 20000, 'inc-freelance'],
    ]);
  });

  it('flags an ambiguous date order and lets the caller switch it', () => {
    const csv = 'Date,Description,Amount\n01/02/2026,A,-1\n03/04/2026,B,-2';
    const a = analyzeStatement(csv);
    expect(a.ambiguousOrder).toBe(true);
    const dmy = extractRows(a.table, a.headerIndex, a.map, { currency: 'PKR', categories: cats, order: 'dmy' });
    const mdy = extractRows(a.table, a.headerIndex, a.map, { currency: 'PKR', categories: cats, order: 'mdy' });
    expect(dmy.rows.map((r) => r.date)).toEqual(['2026-02-01', '2026-04-03']);
    expect(mdy.rows.map((r) => r.date)).toEqual(['2026-01-02', '2026-03-04']);
  });

  it('handles an empty file', () => {
    const a = analyzeStatement('');
    expect(a.table).toEqual([]);
    expect(a.headerIndex).toBe(-1);
  });
});
