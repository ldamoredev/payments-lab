import { UnknownCurrencyError } from './errors';

/**
 * ISO 4217 currency code -> exponent (how many decimal digits the minor unit has).
 *
 * The exponent is the whole reason this table exists. "Two decimals" is a habit,
 * not a rule: JPY has none, KWD has three. Any code that hardcodes 100 as the
 * scale is wrong for a third of the planet, and it is wrong silently.
 *
 * Only currencies this lab actually exercises. Adding one is a one-line change;
 * guessing an exponent is not, so the list stays short and correct.
 */
export const CURRENCY_EXPONENTS = {
  ARS: 2,
  BRL: 2,
  EUR: 2,
  GBP: 2,
  USD: 2,
  UYU: 2,
  // Zero-exponent: the minor unit *is* the major unit. 1000 JPY is 1000, not 100000.
  CLP: 0,
  JPY: 0,
  // Three-exponent: 1 dinar = 1000 fils.
  BHD: 3,
  KWD: 3,
  TND: 3,
} as const;

export type CurrencyCode = keyof typeof CURRENCY_EXPONENTS;

export const CURRENCY_CODES = Object.keys(CURRENCY_EXPONENTS) as readonly CurrencyCode[];

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && Object.hasOwn(CURRENCY_EXPONENTS, value);
}

/**
 * The boundary check. Inside the domain a currency is a `CurrencyCode`; outside
 * (a `CHAR(3)` column, a JSON body, an env var) it is an unvalidated string, and
 * every one of those crossings has to come through here.
 */
export function assertCurrencyCode(value: unknown): CurrencyCode {
  if (!isCurrencyCode(value)) {
    throw new UnknownCurrencyError(value);
  }
  return value;
}

/** Decimal digits in the minor unit. USD -> 2, JPY -> 0, KWD -> 3. */
export function exponentOf(currency: CurrencyCode): number {
  return CURRENCY_EXPONENTS[currency];
}

/** Minor units in one major unit. USD -> 100n, JPY -> 1n, KWD -> 1000n. */
export function scaleOf(currency: CurrencyCode): bigint {
  return 10n ** BigInt(CURRENCY_EXPONENTS[currency]);
}
