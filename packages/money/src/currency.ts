import { UnknownCurrencyError } from './errors';

/**
 * ISO 4217 code -> exponent (decimal digits in the minor unit).
 *
 * The exponent is the whole reason this table exists. "Two decimals" is a habit,
 * not a rule: JPY has none, KWD has three. Any code that hardcodes 100 as the
 * scale is wrong for a third of the planet, and it is wrong silently.
 *
 * Only the currencies this lab actually exercises. Adding one is a one-line
 * change; guessing an exponent is not, so the list stays short and correct.
 */
const EXPONENTS = {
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

export type CurrencyCode = keyof typeof EXPONENTS;

/**
 * A currency, with the one behaviour that matters: it knows its own scale.
 *
 * Instances are interned — `Currency.of('USD')` always returns the same object —
 * so identity comparison is safe and there is no way to end up with two USDs that
 * disagree about the exponent. The constructor is private for the same reason:
 * every currency in the system came from this table.
 *
 * The code is also a type parameter, which is what lets `Money<'USD'>` and
 * `Money<'ARS'>` be different types rather than the same type with a different
 * string in it.
 */
export class Currency<C extends CurrencyCode = CurrencyCode> {
  private static readonly interned = new Map<CurrencyCode, Currency>();

  /** Minor units in one major unit. USD -> 100n, JPY -> 1n, KWD -> 1000n. */
  readonly scale: bigint;

  private constructor(
    readonly code: C,
    readonly exponent: number,
  ) {
    this.scale = 10n ** BigInt(exponent);
    Object.freeze(this);
  }

  static of<C extends CurrencyCode>(code: C): Currency<C> {
    const cached = Currency.interned.get(code);
    if (cached !== undefined) {
      // Safe by construction: the map is only ever written below, keyed by the
      // very code the instance carries.
      return cached as Currency<C>;
    }

    if (!Currency.supports(code)) {
      throw new UnknownCurrencyError(code);
    }

    const created = new Currency(code, EXPONENTS[code]);
    Currency.interned.set(code, created);
    return created as Currency<C>;
  }

  /**
   * The boundary constructor. Inside the domain a currency is a `Currency`;
   * outside — a `CHAR(3)` column, a JSON body, a message header — it is an
   * unvalidated `unknown`, and every one of those crossings comes through here.
   */
  static parse(value: unknown): Currency {
    if (!Currency.supports(value)) {
      throw new UnknownCurrencyError(value);
    }
    return Currency.of(value);
  }

  static supports(value: unknown): value is CurrencyCode {
    return typeof value === 'string' && Object.hasOwn(EXPONENTS, value);
  }

  static all(): readonly Currency[] {
    return Object.keys(EXPONENTS).map((code) => Currency.of(code as CurrencyCode));
  }

  equals(other: Currency): boolean {
    return this.code === other.code;
  }

  toString(): string {
    return this.code;
  }
}
