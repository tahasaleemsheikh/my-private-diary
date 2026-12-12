export const CURRENCIES: { code: string; name: string }[] = [
  { code: 'PKR', name: 'Pakistani Rupee' },
  { code: 'INR', name: 'Indian Rupee' },
  { code: 'BDT', name: 'Bangladeshi Taka' },
  { code: 'USD', name: 'US Dollar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'GBP', name: 'British Pound' },
  { code: 'AED', name: 'UAE Dirham' },
  { code: 'SAR', name: 'Saudi Riyal' },
  { code: 'QAR', name: 'Qatari Riyal' },
  { code: 'KWD', name: 'Kuwaiti Dinar' },
  { code: 'OMR', name: 'Omani Rial' },
  { code: 'TRY', name: 'Turkish Lira' },
  { code: 'CAD', name: 'Canadian Dollar' },
  { code: 'AUD', name: 'Australian Dollar' },
  { code: 'NZD', name: 'New Zealand Dollar' },
  { code: 'MYR', name: 'Malaysian Ringgit' },
  { code: 'SGD', name: 'Singapore Dollar' },
  { code: 'IDR', name: 'Indonesian Rupiah' },
  { code: 'NGN', name: 'Nigerian Naira' },
  { code: 'EGP', name: 'Egyptian Pound' },
  { code: 'ZAR', name: 'South African Rand' },
  { code: 'JPY', name: 'Japanese Yen' },
  { code: 'CNY', name: 'Chinese Yuan' },
];

const REGION_CURRENCY: Record<string, string> = {
  PK: 'PKR', IN: 'INR', BD: 'BDT', US: 'USD', GB: 'GBP', AE: 'AED', SA: 'SAR', QA: 'QAR',
  KW: 'KWD', OM: 'OMR', TR: 'TRY', CA: 'CAD', AU: 'AUD', NZ: 'NZD', MY: 'MYR', SG: 'SGD',
  ID: 'IDR', NG: 'NGN', EG: 'EGP', ZA: 'ZAR', JP: 'JPY', CN: 'CNY', DE: 'EUR', FR: 'EUR',
  IT: 'EUR', ES: 'EUR', NL: 'EUR', IE: 'EUR', BE: 'EUR', AT: 'EUR', PT: 'EUR', FI: 'EUR',
};

export function guessCurrency(locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US'): string {
  const region = locale.split('-')[1]?.toUpperCase();
  return (region && REGION_CURRENCY[region]) || 'USD';
}

const digitsCache = new Map<string, number>();

/** Number of minor-unit digits for a currency (2 for most, 0 for JPY, 3 for KWD). */
export function currencyDigits(code: string): number {
  let d = digitsCache.get(code);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      d = 2;
    }
    digitsCache.set(code, d);
  }
  return d;
}

const fmtCache = new Map<string, Intl.NumberFormat>();

function formatter(code: string, fraction: boolean, compact: boolean): Intl.NumberFormat {
  const k = `${code}|${fraction}|${compact}`;
  let f = fmtCache.get(k);
  if (!f) {
    const digits = currencyDigits(code);
    f = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
      ...(compact
        ? { notation: 'compact', maximumFractionDigits: 1 }
        : { minimumFractionDigits: fraction ? digits : 0, maximumFractionDigits: fraction ? digits : 0 }),
    });
    fmtCache.set(k, f);
  }
  return f;
}

export interface MoneyFormatOptions {
  compact?: boolean;
  /** Prefix + for positive numbers */
  signed?: boolean;
}

/** Formats integer minor units. Decimals are only shown when the amount has them. */
export function formatMoney(minor: number, code: string, opts: MoneyFormatOptions = {}): string {
  const digits = currencyDigits(code);
  const scale = 10 ** digits;
  const value = minor / scale;
  const hasFraction = minor % scale !== 0;
  const s = formatter(code, hasFraction, !!opts.compact && Math.abs(value) >= 10_000).format(value);
  return opts.signed && minor > 0 ? '+' + s : s;
}

/** Parses what the user typed into integer minor units. Returns null if invalid or not positive. */
export function parseAmount(input: string, code: string): number | null {
  if (/-/.test(input)) return null;
  const cleaned = input.replace(/[\s,]/g, '').replace(/^[^\d.]+/, '');
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === '' || cleaned === '.') return null;
  const digits = currencyDigits(code);
  const minor = Math.round(parseFloat(cleaned) * 10 ** digits);
  if (!Number.isFinite(minor) || minor <= 0 || minor > 1e15) return null;
  return minor;
}

/** Minor units to an editable string, e.g. 123450 -> "1234.5" */
export function toInputString(minor: number, code: string): string {
  const digits = currencyDigits(code);
  return String(minor / 10 ** digits);
}
