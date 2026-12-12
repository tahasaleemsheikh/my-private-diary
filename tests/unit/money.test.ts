import { describe, expect, it } from 'vitest';
import { currencyDigits, formatMoney, guessCurrency, parseAmount, toInputString } from '../../src/lib/money';

describe('currencyDigits', () => {
  it('knows minor units', () => {
    expect(currencyDigits('USD')).toBe(2);
    expect(currencyDigits('EUR')).toBe(2);
    expect(currencyDigits('JPY')).toBe(0);
    // CLDR (used by browsers and Node) gives PKR whole rupees; either is fine as long as it is consistent.
    expect([0, 2]).toContain(currencyDigits('PKR'));
    expect(currencyDigits('KWD')).toBe(3);
  });

  it('falls back to 2 for an unknown code', () => {
    expect(currencyDigits('not-a-code')).toBe(2);
  });
});

describe('parseAmount', () => {
  it('reads what people type', () => {
    expect(parseAmount('1,234.50', 'USD')).toBe(123450);
    expect(parseAmount('  12 ', 'USD')).toBe(1200);
    expect(parseAmount('.5', 'USD')).toBe(50);
    const pkr = 10 ** currencyDigits('PKR');
    expect(parseAmount('1500', 'PKR')).toBe(1500 * pkr);
    expect(parseAmount('Rs 250', 'PKR')).toBe(250 * pkr);
    expect(parseAmount('$9.99', 'USD')).toBe(999);
    expect(parseAmount('0.1', 'USD')).toBe(10);
  });

  it('rejects invalid, zero and negative amounts', () => {
    for (const bad of ['', ' ', '.', 'abc', '0', '0.00', '-5', '- 5', '1.2.3', '12abc']) {
      expect(parseAmount(bad, 'USD'), JSON.stringify(bad)).toBeNull();
    }
  });

  it('uses the currency’s minor units', () => {
    expect(parseAmount('1500', 'JPY')).toBe(1500);
    expect(parseAmount('1.5', 'KWD')).toBe(1500);
  });
});

describe('formatMoney', () => {
  it('shows decimals only when the amount has them', () => {
    const whole = formatMoney(100000, 'USD');
    expect(whole).toMatch(/1,000/);
    expect(whole).not.toMatch(/\.00/);
    expect(formatMoney(123450, 'USD')).toMatch(/1,234\.50/);
    expect(formatMoney(5, 'USD')).toMatch(/0\.05/);
  });

  it('uses a currency symbol', () => {
    expect(formatMoney(100, 'USD')).toContain('$');
    expect(formatMoney(1500, 'JPY')).toMatch(/1,500/);
  });

  it('adds a plus sign when asked', () => {
    expect(formatMoney(100, 'USD', { signed: true }).startsWith('+')).toBe(true);
    expect(formatMoney(100, 'USD').startsWith('+')).toBe(false);
  });

  it('can compact large amounts', () => {
    expect(formatMoney(150_000_000, 'USD', { compact: true })).toMatch(/1\.5M/);
    // small amounts stay exact
    expect(formatMoney(99900, 'USD', { compact: true })).toMatch(/999/);
  });
});

describe('toInputString', () => {
  it('turns minor units back into editable text', () => {
    expect(toInputString(123450, 'USD')).toBe('1234.5');
    expect(toInputString(100, 'USD')).toBe('1');
    expect(toInputString(1500, 'JPY')).toBe('1500');
  });

  it('round-trips with parseAmount', () => {
    for (const v of [1, 99, 100, 123456, 999999]) {
      expect(parseAmount(toInputString(v, 'USD'), 'USD')).toBe(v);
    }
  });
});

describe('guessCurrency', () => {
  it('guesses from the locale region', () => {
    expect(guessCurrency('en-PK')).toBe('PKR');
    expect(guessCurrency('ur-PK')).toBe('PKR');
    expect(guessCurrency('en-GB')).toBe('GBP');
    expect(guessCurrency('de-DE')).toBe('EUR');
    expect(guessCurrency('en')).toBe('USD');
  });
});
