import { assertCurrencyCode, type CurrencyCode, exponentOf, scaleOf } from './currency';
import { CurrencyMismatchError, InvalidAmountError } from './errors';
import type { Rate } from './rate';
import { DEFAULT_ROUNDING, divideRounded, type RoundingMode } from './rounding';

/**
 * An amount of money: a whole number of minor units, plus the currency it is
 * denominated in.
 *
 * Two decisions are baked into this shape and both are ADR-worthy:
 *
 *  - `amount` is a `bigint` of *minor units* (cents, fils, yen). Never a float,
 *    never a decimal string that gets parsed on the way in. It maps 1:1 onto the
 *    `BIGINT` column in the ledger, so no representation changes at the database
 *    boundary. See docs/adr/0001.
 *  - `currency` is a type parameter, not just a field. `add(usd, ars)` is a
 *    compile error, not a runtime one. See `NoInfer` below.
 *
 * The object is frozen because a `Money` is a value: two amounts that are equal
 * are interchangeable, and nothing downstream is allowed to mutate one in place.
 */
export interface Money<C extends CurrencyCode = CurrencyCode> {
  readonly amount: bigint;
  readonly currency: C;
}

function build<C extends CurrencyCode>(amount: bigint, currency: C): Money<C> {
  return Object.freeze({ amount, currency });
}

/**
 * The primary constructor. `fromMinorUnits(1250n, 'USD')` is USD 12.50.
 *
 * A plain `number` is accepted only when it is a safe integer, because that is the
 * only case where the value survived JSON or arithmetic without losing precision.
 * `12.5` is rejected on purpose: a fractional minor unit is not money, it is a
 * rounding decision that nobody made yet.
 */
export function fromMinorUnits<C extends CurrencyCode>(amount: bigint | number, currency: C): Money<C> {
  assertCurrencyCode(currency);

  if (typeof amount === 'number') {
    if (!Number.isSafeInteger(amount)) {
      throw new InvalidAmountError(
        `Minor units must be a safe integer, got ${amount}. Use a bigint, or fromDecimalString for a decimal value.`,
      );
    }
    return build(BigInt(amount), currency);
  }

  return build(amount, currency);
}

/** USD 0.00. Handy enough in the ledger to deserve a name. */
export function zero<C extends CurrencyCode>(currency: C): Money<C> {
  return fromMinorUnits(0n, currency);
}

const DECIMAL_PATTERN = /^[+-]?\d+(\.\d+)?$/;

/**
 * Parses a decimal literal in *major* units: `'12.34'` USD -> 1234 minor units.
 *
 * More fraction digits than the currency has is an error, not a rounding
 * opportunity. `'12.345'` USD means the caller has a third of a cent it has not
 * decided what to do with, and guessing here is how money quietly disappears.
 * The currency's exponent drives everything: `'1234'` JPY is 1234, `'1.234'` KWD
 * is 1234, and the same string means different amounts in different currencies.
 */
export function fromDecimalString<C extends CurrencyCode>(value: string, currency: C): Money<C> {
  assertCurrencyCode(currency);

  if (!DECIMAL_PATTERN.test(value)) {
    throw new InvalidAmountError(`Not a decimal literal: ${JSON.stringify(value)}`);
  }

  const exponent = exponentOf(currency);
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = value.replace(/^[+-]/, '').split('.');

  if (fraction.length > exponent) {
    throw new InvalidAmountError(
      `${currency} has ${exponent} decimal digit(s); ${value} has ${fraction.length} and cannot be represented exactly.`,
    );
  }

  const minor = BigInt(whole + fraction.padEnd(exponent, '0'));
  return build(negative ? -minor : minor, currency);
}

/**
 * The boundary constructor: builds a `Money` from values that were never
 * type-checked — a row out of Postgres, a JSON body, a message off the broker.
 *
 * `pg` returns `BIGINT` as a string precisely so it does not lose precision on the
 * way through `Number`, so a string amount is the expected shape here, not an edge
 * case.
 */
export function parseMoney(amount: string | number | bigint, currency: unknown): Money {
  const code = assertCurrencyCode(currency);

  if (typeof amount === 'string') {
    if (!/^[+-]?\d+$/.test(amount)) {
      throw new InvalidAmountError(`Not an integer amount of minor units: ${JSON.stringify(amount)}`);
    }
    return build(BigInt(amount), code);
  }

  return fromMinorUnits(amount, code);
}

/** What goes into a `BIGINT` parameter. No conversion, no scaling, no surprises. */
export function toMinorUnitsString(value: Money): string {
  return value.amount.toString();
}

/**
 * Runtime currency guard. The type parameter already prevents this statically for
 * anything the compiler saw; this catches the values that came in through
 * `parseMoney` and were only ever typed by assertion.
 */
export function assertSameCurrency(left: Money, right: Money): void {
  if (left.currency !== right.currency) {
    throw new CurrencyMismatchError(left.currency, right.currency);
  }
}

/**
 * `NoInfer` on the second operand is what makes `add(usd, ars)` a compile error.
 *
 * Without it TypeScript infers `C` from *both* arguments and happily widens to
 * `'USD' | 'ARS'`, so the mismatch only surfaces at runtime. With it, `C` is fixed
 * by the first argument and the second has to match it.
 */
export function add<C extends CurrencyCode>(left: Money<C>, right: NoInfer<Money<C>>): Money<C> {
  assertSameCurrency(left, right);
  return build(left.amount + right.amount, left.currency);
}

export function subtract<C extends CurrencyCode>(left: Money<C>, right: NoInfer<Money<C>>): Money<C> {
  assertSameCurrency(left, right);
  return build(left.amount - right.amount, left.currency);
}

export function negate<C extends CurrencyCode>(value: Money<C>): Money<C> {
  return build(-value.amount, value.currency);
}

export function abs<C extends CurrencyCode>(value: Money<C>): Money<C> {
  return value.amount < 0n ? negate(value) : value;
}

export function sum<C extends CurrencyCode>(values: readonly Money<C>[], currency: C): Money<C> {
  return values.reduce<Money<C>>((acc, value) => add(acc, value), zero(currency));
}

/**
 * Multiplies by an integer scalar (exact) or by a `Rate` (rounded).
 *
 * A non-integer `number` is rejected rather than rounded, and the error says what
 * to use instead. `multiply(m, 0.0295)` is the single most common way to introduce
 * a floating-point bug into a payment system, so the API refuses to make it easy.
 */
export function multiply<C extends CurrencyCode>(
  value: Money<C>,
  factor: bigint | number | Rate,
  options?: { rounding?: RoundingMode },
): Money<C> {
  if (typeof factor === 'bigint') {
    return build(value.amount * factor, value.currency);
  }

  if (typeof factor === 'number') {
    if (!Number.isSafeInteger(factor)) {
      throw new InvalidAmountError(
        `A fractional factor must be exact: use rate('${factor}') or percent(...) instead of the number ${factor}.`,
      );
    }
    return build(value.amount * BigInt(factor), value.currency);
  }

  const rounding = options?.rounding ?? DEFAULT_ROUNDING;
  const rounded = divideRounded(value.amount * factor.numerator, factor.denominator, rounding);
  return build(rounded, value.currency);
}

/** -1, 0 or 1. Same shape as a comparator, so it drops straight into `sort`. */
export function compare<C extends CurrencyCode>(left: Money<C>, right: NoInfer<Money<C>>): -1 | 0 | 1 {
  assertSameCurrency(left, right);
  if (left.amount < right.amount) return -1;
  if (left.amount > right.amount) return 1;
  return 0;
}

export function equals<C extends CurrencyCode>(left: Money<C>, right: NoInfer<Money<C>>): boolean {
  return left.currency === right.currency && left.amount === right.amount;
}

export function isZero(value: Money): boolean {
  return value.amount === 0n;
}

export function isPositive(value: Money): boolean {
  return value.amount > 0n;
}

export function isNegative(value: Money): boolean {
  return value.amount < 0n;
}

/** Exposed for `format`; also the honest answer to "how many cents in a dollar". */
export function minorUnitsPerMajor(value: Money): bigint {
  return scaleOf(value.currency);
}
