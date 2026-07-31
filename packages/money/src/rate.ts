import { InvalidAmountError } from './errors';

const DECIMAL_PATTERN = /^[+-]?\d+(\.\d+)?$/;

/**
 * An exact rational factor: `numerator / denominator`, denominator always positive.
 *
 * This class exists because a fee of 2.95% is not `0.0295`. `0.0295` is not
 * representable in binary floating point, so the moment a rate becomes a `number`
 * the result of applying it is already wrong before any rounding decision is made.
 * As a rational it is exactly 295/10000, and it stays exact until something
 * explicitly rounds it back to a whole minor unit.
 *
 * Immutable: `times` returns a new `Rate`, it does not mutate the receiver.
 */
export class Rate {
  private constructor(
    readonly numerator: bigint,
    readonly denominator: bigint,
  ) {
    Object.freeze(this);
  }

  /**
   * Parses a decimal literal. `Rate.of('0.0295')` is 295/10000.
   *
   * A string and not a number, on purpose: taking a `number` here would accept
   * `0.1 + 0.2` and quietly build a rate of 0.30000000000000004.
   */
  static of(decimal: string): Rate {
    if (!DECIMAL_PATTERN.test(decimal)) {
      throw new InvalidAmountError(`Not a decimal literal: ${JSON.stringify(decimal)}`);
    }

    const negative = decimal.startsWith('-');
    const [whole = '0', fraction = ''] = decimal.replace(/^[+-]/, '').split('.');
    const numerator = BigInt(whole + fraction);

    return Rate.ratio(negative ? -numerator : numerator, 10n ** BigInt(fraction.length));
  }

  /** `Rate.percent('2.95')` is `Rate.of('0.0295')`, spelled the way a fee schedule is. */
  static percent(decimal: string): Rate {
    const parsed = Rate.of(decimal);
    return Rate.ratio(parsed.numerator, parsed.denominator * 100n);
  }

  /** Normalises the sign onto the numerator and reduces the fraction. */
  static ratio(numerator: bigint, denominator: bigint): Rate {
    if (denominator === 0n) {
      throw new InvalidAmountError('Rate denominator cannot be zero');
    }

    const sign = denominator < 0n ? -1n : 1n;
    const n = numerator * sign;
    const d = denominator * sign;
    const divisor = Rate.greatestCommonDivisor(n, d) || 1n;

    return new Rate(n / divisor, d / divisor);
  }

  static readonly one: Rate = Rate.ratio(1n, 1n);

  /** Reduction keeps composed rates from growing unbounded. */
  private static greatestCommonDivisor(a: bigint, b: bigint): bigint {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) {
      [x, y] = [y, x % y];
    }
    return x;
  }

  /**
   * Multiplies two rates without rounding between them.
   *
   * This is the escape hatch for "round once at the end". A chain of percentages
   * applied one at a time rounds at every step and accumulates the error;
   * composing them first collapses the chain into a single exact factor with a
   * single rounding at the end. See docs/adr/0002.
   */
  times(other: Rate): Rate {
    return Rate.ratio(this.numerator * other.numerator, this.denominator * other.denominator);
  }

  equals(other: Rate): boolean {
    // Both are reduced and sign-normalised, so structural equality is exact.
    return this.numerator === other.numerator && this.denominator === other.denominator;
  }

  toString(): string {
    return `${this.numerator}/${this.denominator}`;
  }
}
