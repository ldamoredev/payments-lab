import { Currency, type CurrencyCode } from './currency';
import { AllocationError, CurrencyMismatchError, InvalidAmountError } from './errors';
import { Rate } from './rate';
import { RoundingMode } from './rounding';

const DECIMAL_PATTERN = /^[+-]?\d+(\.\d+)?$/;
const INTEGER_PATTERN = /^[+-]?\d+$/;

/**
 * An amount of money: a whole number of minor units, in a currency.
 *
 * Three decisions are baked into this class, and two of them have ADRs:
 *
 *  - The amount is a `bigint` of *minor units* (cents, fils, yen). Never a float,
 *    never a decimal parsed on the way in. It maps 1:1 onto the `BIGINT` column in
 *    the ledger, so nothing changes representation at the database boundary.
 *    See docs/adr/0001.
 *  - The currency code is a type parameter, not just a field, so `Money<'USD'>` and
 *    `Money<'ARS'>` are different types. `usd.add(ars)` does not compile: the
 *    parameter of `add` is `Money<C>` and `C` is already fixed by the receiver.
 *  - Every operation returns a new `Money`. Instances are frozen, and the
 *    constructor is private so the only way to build one is through a factory that
 *    validated its input. A value object that can be mutated is not a value object.
 */
export class Money<C extends CurrencyCode = CurrencyCode> {
  private constructor(
    readonly amount: bigint,
    readonly currency: Currency<C>,
  ) {
    Object.freeze(this);
  }

  /**
   * The primary factory. `Money.of(1250n, 'USD')` is USD 12.50.
   *
   * A plain `number` is accepted only when it is a safe integer, because that is
   * the only case where the value survived JSON or arithmetic without losing
   * precision. `12.5` is rejected on purpose: a fractional minor unit is not money,
   * it is a rounding decision nobody has made yet.
   */
  static of<C extends CurrencyCode>(amount: bigint | number, code: C): Money<C> {
    const currency = Currency.of(code);

    if (typeof amount === 'number') {
      if (!Number.isSafeInteger(amount)) {
        throw new InvalidAmountError(
          `Minor units must be a safe integer, got ${amount}. Use a bigint, or Money.fromDecimal for a decimal value.`,
        );
      }
      return new Money(BigInt(amount), currency);
    }

    return new Money(amount, currency);
  }

  /** USD 0.00. Comes up often enough in the ledger to deserve a name. */
  static zero<C extends CurrencyCode>(code: C): Money<C> {
    return Money.of(0n, code);
  }

  /**
   * Parses a decimal literal in *major* units: `'12.34'` USD -> 1234 minor units.
   *
   * More fraction digits than the currency has is an error, not a rounding
   * opportunity. `'12.345'` USD means the caller holds a third of a cent it has not
   * decided what to do with, and guessing here is how money quietly disappears.
   * The exponent drives everything: `'1234'` JPY is 1234, `'1.234'` KWD is 1234,
   * and the same string means different amounts in different currencies.
   */
  static fromDecimal<C extends CurrencyCode>(value: string, code: C): Money<C> {
    const currency = Currency.of(code);

    if (!DECIMAL_PATTERN.test(value)) {
      throw new InvalidAmountError(`Not a decimal literal: ${JSON.stringify(value)}`);
    }

    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = value.replace(/^[+-]/, '').split('.');

    if (fraction.length > currency.exponent) {
      throw new InvalidAmountError(
        `${currency.code} has ${currency.exponent} decimal digit(s); ${value} has ${fraction.length} and cannot be represented exactly.`,
      );
    }

    const minorUnits = BigInt(whole + fraction.padEnd(currency.exponent, '0'));
    return new Money(negative ? -minorUnits : minorUnits, currency);
  }

  /**
   * The boundary factory: builds a `Money` from values that were never
   * type-checked — a row out of Postgres, a JSON body, a message off the broker.
   *
   * `pg` returns `BIGINT` as a string precisely so it does not lose precision
   * through `Number`, so a string amount is the expected shape here, not an edge
   * case. The return type is `Money<CurrencyCode>`, which is the honest one: at a
   * boundary nobody knows the currency at compile time.
   */
  static parse(amount: string | number | bigint, currency: unknown): Money {
    const parsedCurrency = Currency.parse(currency);

    if (typeof amount === 'string') {
      if (!INTEGER_PATTERN.test(amount)) {
        throw new InvalidAmountError(
          `Not an integer amount of minor units: ${JSON.stringify(amount)}`,
        );
      }
      return Money.of(BigInt(amount), parsedCurrency.code);
    }

    return Money.of(amount, parsedCurrency.code);
  }

  /** Adds a list of amounts. The currency is explicit because an empty list has none. */
  static sum<C extends CurrencyCode>(values: readonly Money<C>[], code: C): Money<C> {
    return values.reduce<Money<C>>((total, value) => total.add(value), Money.zero(code));
  }

  get code(): C {
    return this.currency.code;
  }

  add(other: Money<C>): Money<C> {
    this.assertSameCurrency(other);
    return new Money(this.amount + other.amount, this.currency);
  }

  subtract(other: Money<C>): Money<C> {
    this.assertSameCurrency(other);
    return new Money(this.amount - other.amount, this.currency);
  }

  negated(): Money<C> {
    return new Money(-this.amount, this.currency);
  }

  absolute(): Money<C> {
    return this.isNegative() ? this.negated() : this;
  }

  /**
   * Multiplies by an integer scalar (exact) or by a `Rate` (rounded).
   *
   * A non-integer `number` is rejected rather than rounded, and the error says what
   * to use instead. `multiply(0.0295)` is the single most common way to introduce a
   * floating-point bug into a payment system, so the API refuses to make it easy.
   */
  multiply(factor: bigint | number | Rate, rounding: RoundingMode = RoundingMode.default): Money<C> {
    if (factor instanceof Rate) {
      const rounded = rounding.divide(this.amount * factor.numerator, factor.denominator);
      return new Money(rounded, this.currency);
    }

    if (typeof factor === 'number') {
      if (!Number.isSafeInteger(factor)) {
        throw new InvalidAmountError(
          `A fractional factor must be exact: use Rate.of('${factor}') or Rate.percent(...) instead of the number ${factor}.`,
        );
      }
      return new Money(this.amount * BigInt(factor), this.currency);
    }

    return new Money(this.amount * factor, this.currency);
  }

  /**
   * Splits this amount by a vector of weights, losing nothing and inventing
   * nothing: the parts always sum back to exactly this amount.
   *
   * The naive version — divide, round each part, hand them out — is wrong twice
   * over. Rounding each part up leaks money the system does not have; rounding each
   * part down leaves orphan cents that land in no account, and in a double-entry
   * ledger an orphan cent is a transaction that does not sum to zero.
   *
   * So: truncate every share toward zero, which guarantees the leftover has the
   * same sign as the total and is smaller than the number of recipients, then hand
   * the leftover out one minor unit at a time.
   *
   * The distribution is *deterministic and biased*: the earliest recipients get the
   * extra unit, every time. Deterministic matters — a retry has to produce the same
   * postings. Fair across repeated splits does not, at this layer: that would need
   * persisted state, and a value object must not have any.
   */
  allocate(ratios: readonly (bigint | number)[]): Money<C>[] {
    const weights = Money.weightsFrom(ratios);
    const totalWeight = weights.reduce((total, weight) => total + weight, 0n);

    // Truncation toward zero, which is what bigint `/` already does. Each share is
    // therefore at most one minor unit short in absolute value, and only for
    // weights greater than zero.
    const shares = weights.map((weight) => (this.amount * weight) / totalWeight);
    const distributed = shares.reduce((total, share) => total + share, 0n);

    let remainder = this.amount - distributed;
    const step = remainder < 0n ? -1n : 1n;

    // |remainder| < number of non-zero weights, so this terminates well before the
    // wrap-around. The modulo is there so a future change to the truncation cannot
    // turn a bug into an infinite loop.
    for (let index = 0; remainder !== 0n; index = (index + 1) % shares.length) {
      const weight = weights[index];
      const share = shares[index];
      // A zero weight asked for nothing and gets nothing, not even the leftover.
      if (weight === undefined || share === undefined || weight === 0n) {
        continue;
      }
      shares[index] = share + step;
      remainder -= step;
    }

    return shares.map((share) => new Money(share, this.currency));
  }

  /** Even split into `parts` recipients. The remainder still lands on the first ones. */
  split(parts: number): Money<C>[] {
    if (!Number.isSafeInteger(parts) || parts <= 0) {
      throw new AllocationError(`Parts must be a positive integer, got ${parts}`);
    }
    return this.allocate(new Array<bigint>(parts).fill(1n));
  }

  private static weightsFrom(ratios: readonly (bigint | number)[]): bigint[] {
    if (ratios.length === 0) {
      throw new AllocationError('Cannot allocate across zero recipients');
    }

    const weights = ratios.map((ratio, index) => {
      if (typeof ratio === 'number' && !Number.isSafeInteger(ratio)) {
        throw new AllocationError(`Ratio at index ${index} must be an integer, got ${ratio}`);
      }
      const weight = BigInt(ratio);
      if (weight < 0n) {
        throw new AllocationError(`Ratio at index ${index} must not be negative, got ${weight}`);
      }
      return weight;
    });

    if (weights.every((weight) => weight === 0n)) {
      throw new AllocationError('Ratios must not all be zero');
    }

    return weights;
  }

  /** -1, 0 or 1. Same shape as a comparator, so it drops straight into `sort`. */
  compareTo(other: Money<C>): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    if (this.amount < other.amount) return -1;
    if (this.amount > other.amount) return 1;
    return 0;
  }

  /**
   * Structural equality, across currencies too — unlike `compareTo`, which throws.
   * "Are these the same amount of money" always has an answer; "which one is
   * larger" does not, when they are in different currencies.
   */
  equals(other: Money): boolean {
    return this.amount === other.amount && this.currency.equals(other.currency);
  }

  isZero(): boolean {
    return this.amount === 0n;
  }

  isPositive(): boolean {
    return this.amount > 0n;
  }

  isNegative(): boolean {
    return this.amount < 0n;
  }

  isSameCurrencyAs(other: Money): boolean {
    return this.currency.equals(other.currency);
  }

  /**
   * Runtime currency guard. The type parameter already prevents this statically for
   * anything the compiler saw; this is the backstop for values that came in through
   * `Money.parse` and were only ever typed by assertion.
   */
  private assertSameCurrency(other: Money): void {
    if (!this.isSameCurrencyAs(other)) {
      throw new CurrencyMismatchError(this.currency.code, other.currency.code);
    }
  }

  /** What goes into a `BIGINT` parameter. No conversion, no scaling, no surprises. */
  toMinorUnitsString(): string {
    return this.amount.toString();
  }

  /**
   * The decimal representation in major units: `'12.34'`, `'-0.05'`, `'1234'` (JPY),
   * `'1.234'` (KWD).
   *
   * Built by slicing digits, not by dividing. `Number(amount) / 100` would put a
   * float on the display path, which is how a balance ends up rendered as
   * 12.339999999999998 in a statement that is otherwise perfectly correct.
   */
  toDecimalString(): string {
    const negative = this.isNegative();
    const magnitude = negative ? -this.amount : this.amount;
    const sign = negative ? '-' : '';

    if (this.currency.exponent === 0) {
      return `${sign}${magnitude}`;
    }

    const whole = magnitude / this.currency.scale;
    const fraction = (magnitude % this.currency.scale)
      .toString()
      .padStart(this.currency.exponent, '0');

    return `${sign}${whole}.${fraction}`;
  }

  /**
   * `'USD 12.34'`. Code, space, amount.
   *
   * No `Intl`, no symbols, no locale, no thousands separators — deliberately. This
   * is a debugging and logging representation, not a UI one. Locale-aware
   * presentation belongs at the edge that knows who is reading it, and
   * `Intl.NumberFormat` cannot take a bigint of minor units without a division that
   * reintroduces a float.
   */
  format(): string {
    return `${this.currency.code} ${this.toDecimalString()}`;
  }

  toString(): string {
    return this.format();
  }

  /**
   * `JSON.stringify` throws on a bigint, so without this a `Money` inside a
   * response body is a runtime error at the worst possible moment. Serialising to
   * minor units plus a currency code — never to a decimal number — keeps the wire
   * format exactly as exact as the in-memory one. See docs/adr/0001.
   */
  toJSON(): { amount: string; currency: C } {
    return { amount: this.toMinorUnitsString(), currency: this.currency.code };
  }
}
