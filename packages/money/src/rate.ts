import { InvalidAmountError } from './errors';

/**
 * An exact rational factor: `numerator / denominator`, denominator always positive.
 *
 * This type exists because a fee of 2.95% is not `0.0295`. `0.0295` is not
 * representable in binary floating point, so the moment a rate becomes a `number`
 * the result of applying it is already wrong before any rounding decision is made.
 * As a rational it is exactly 295/10000, and every multiplication stays exact until
 * something explicitly rounds it back to a whole minor unit.
 */
export interface Rate {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

const DECIMAL_PATTERN = /^[+-]?\d+(\.\d+)?$/;

/** Greatest common divisor, so composed rates do not grow unbounded. */
function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    [x, y] = [y, x % y];
  }
  return x;
}

/** Normalises the sign onto the numerator and reduces the fraction. */
export function ratio(numerator: bigint, denominator: bigint): Rate {
  if (denominator === 0n) {
    throw new InvalidAmountError('Rate denominator cannot be zero');
  }
  const sign = denominator < 0n ? -1n : 1n;
  const n = numerator * sign;
  const d = denominator * sign;
  const divisor = gcd(n, d) || 1n;
  return { numerator: n / divisor, denominator: d / divisor };
}

/**
 * Parses a decimal string into an exact rational. `'0.0295'` -> 295/10000.
 *
 * A string and not a number, on purpose: taking a `number` here would accept
 * `0.1 + 0.2` and silently build a rate of 0.30000000000000004.
 */
export function rate(decimal: string): Rate {
  if (!DECIMAL_PATTERN.test(decimal)) {
    throw new InvalidAmountError(`Not a decimal literal: ${JSON.stringify(decimal)}`);
  }

  const negative = decimal.startsWith('-');
  const unsigned = decimal.replace(/^[+-]/, '');
  const [whole = '0', fraction = ''] = unsigned.split('.');

  const numerator = BigInt(whole + fraction);
  const denominator = 10n ** BigInt(fraction.length);
  return ratio(negative ? -numerator : numerator, denominator);
}

/** `percent('2.95')` is `rate('0.0295')`, spelled the way a fee schedule is written. */
export function percent(decimal: string): Rate {
  const parsed = rate(decimal);
  return ratio(parsed.numerator, parsed.denominator * 100n);
}

/**
 * Multiplies rates without rounding between them.
 *
 * This is the escape hatch for "round once at the end". A chain of percentages
 * applied one at a time rounds at every step and accumulates the error; composing
 * the rates first collapses the chain into a single exact factor with a single
 * rounding at the end. See docs/adr/0002.
 */
export function composeRates(...rates: readonly Rate[]): Rate {
  return rates.reduce<Rate>(
    (acc, r) => ratio(acc.numerator * r.numerator, acc.denominator * r.denominator),
    { numerator: 1n, denominator: 1n },
  );
}
