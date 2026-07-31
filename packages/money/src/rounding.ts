import { InvalidAmountError } from './errors';

/**
 * How a division resolves the fraction that does not fit in a whole minor unit.
 *
 * This is a strategy, not an enum with a `switch`: each policy is a class, the
 * shared arithmetic lives in `divide` here, and the subclass only answers the one
 * question that actually differs — what to do with the leftover fraction. Adding
 * a mode means writing a class, not editing a `switch` that four call sites reach.
 *
 * Instances are stateless singletons (`RoundingMode.halfEven`), so passing one
 * around costs nothing and comparing two is identity comparison.
 */
export abstract class RoundingMode {
  protected constructor(readonly name: string) {}

  /**
   * Integer division with this policy. `denominator` must be positive; callers
   * normalise the sign onto the numerator so "away from zero" means the same
   * thing on both sides of zero.
   *
   * Note what is *not* here: no float, no `Number`, no `Math.round`. A division is
   * the only place an amount can stop being a whole number of minor units, so it
   * is the only place rounding is allowed to happen at all.
   */
  divide(numerator: bigint, denominator: bigint): bigint {
    if (denominator <= 0n) {
      throw new InvalidAmountError(`Denominator must be positive, got ${denominator}`);
    }

    // bigint `/` truncates toward zero and `%` keeps the numerator's sign, so the
    // quotient is always the neighbour on the zero side and `sign` is the direction
    // the discarded fraction points in.
    const quotient = numerator / denominator;
    const remainder = numerator % denominator;
    if (remainder === 0n) {
      return quotient;
    }

    const sign = remainder < 0n ? -1n : 1n;
    // Comparing 2*|remainder| against the denominator answers "is the fraction
    // below, above, or exactly at one half" without ever leaving integer arithmetic.
    const doubledRemainder = 2n * (remainder < 0n ? -remainder : remainder);

    return this.resolve(quotient, sign, doubledRemainder, denominator);
  }

  /**
   * @param quotient          the neighbour on the zero side
   * @param sign              +1n or -1n, the direction away from zero
   * @param doubledRemainder  2*|remainder|, to be compared against `denominator`
   */
  protected abstract resolve(
    quotient: bigint,
    sign: bigint,
    doubledRemainder: bigint,
    denominator: bigint,
  ): bigint;

  toString(): string {
    return this.name;
  }

  /**
   * Banker's rounding: ties go to the even neighbour. The default, because over
   * many operations the ties cancel out instead of accumulating in one direction,
   * which is what keeps a fee schedule from drifting the house's way.
   */
  static readonly halfEven: RoundingMode = new (class extends RoundingMode {
    constructor() {
      super('half-even');
    }

    protected override resolve(
      quotient: bigint,
      sign: bigint,
      doubledRemainder: bigint,
      denominator: bigint,
    ): bigint {
      if (doubledRemainder > denominator) return quotient + sign;
      if (doubledRemainder < denominator) return quotient;
      return quotient % 2n === 0n ? quotient : quotient + sign;
    }
  })();

  /**
   * Ties go away from zero. What a human expects, what most fee agreements are
   * written in, and biased by design.
   */
  static readonly halfUp: RoundingMode = new (class extends RoundingMode {
    constructor() {
      super('half-up');
    }

    protected override resolve(
      quotient: bigint,
      sign: bigint,
      doubledRemainder: bigint,
      denominator: bigint,
    ): bigint {
      return doubledRemainder >= denominator ? quotient + sign : quotient;
    }
  })();

  /**
   * Truncation. Used by `Money.allocate`, where the leftover is not discarded but
   * handed out explicitly.
   */
  static readonly towardZero: RoundingMode = new (class extends RoundingMode {
    constructor() {
      super('toward-zero');
    }

    protected override resolve(quotient: bigint): bigint {
      return quotient;
    }
  })();

  static readonly default: RoundingMode = RoundingMode.halfEven;
}
