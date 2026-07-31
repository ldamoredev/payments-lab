import { InvalidAmountError } from './errors';

/**
 * How to resolve the fraction when a division does not land on a whole minor unit.
 *
 * Deliberately three modes and not the twelve that BigDecimal ships. Every extra
 * mode is a decision someone has to defend later, and these three cover the cases
 * that show up in a payment system:
 *
 *  - `half-even` (banker's rounding): ties go to the even neighbour. The default.
 *    Over many operations the ties cancel out instead of accumulating in one
 *    direction, which is what keeps a fee schedule from drifting the house's way.
 *  - `half-up`: ties go away from zero. What a human expects, what most fee
 *    agreements are written in, and biased by design.
 *  - `toward-zero`: truncation. Used by `allocate`, where the leftover is not
 *    discarded but handed out explicitly.
 */
export type RoundingMode = 'half-even' | 'half-up' | 'toward-zero';

export const DEFAULT_ROUNDING: RoundingMode = 'half-even';

/**
 * Integer division with an explicit rounding policy. `denominator` must be positive;
 * callers normalise the sign onto the numerator so that "away from zero" means the
 * same thing on both sides of zero.
 *
 * Note what is *not* here: no float, no `Number`, no `Math.round`. A division is the
 * only place a money amount can stop being a whole number of minor units, so it is
 * the only place rounding is allowed to happen at all.
 */
export function divideRounded(numerator: bigint, denominator: bigint, mode: RoundingMode): bigint {
  if (denominator <= 0n) {
    throw new InvalidAmountError(`Denominator must be positive, got ${denominator}`);
  }

  // BigInt `/` truncates toward zero and `%` keeps the numerator's sign, so the
  // quotient is always the neighbour on the zero side and `sign` is the direction
  // of the discarded fraction.
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n) {
    return quotient;
  }

  const sign = remainder < 0n ? -1n : 1n;
  // Comparing 2*|remainder| against the denominator answers "is the fraction above,
  // below, or exactly at one half" without ever leaving integer arithmetic.
  const doubled = 2n * (remainder < 0n ? -remainder : remainder);

  switch (mode) {
    case 'toward-zero':
      return quotient;
    case 'half-up':
      return doubled >= denominator ? quotient + sign : quotient;
    case 'half-even':
      if (doubled > denominator) return quotient + sign;
      if (doubled < denominator) return quotient;
      return quotient % 2n === 0n ? quotient : quotient + sign;
  }
}
