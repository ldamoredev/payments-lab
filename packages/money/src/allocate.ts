import type { CurrencyCode } from './currency';
import { AllocationError } from './errors';
import { fromMinorUnits, type Money } from './money';

function toRatio(value: bigint | number, index: number): bigint {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AllocationError(`Ratio at index ${index} must be an integer, got ${value}`);
    }
    value = BigInt(value);
  }
  if (value < 0n) {
    throw new AllocationError(`Ratio at index ${index} must not be negative, got ${value}`);
  }
  return value;
}

/**
 * Splits an amount according to a vector of weights, losing nothing and inventing
 * nothing: the parts always sum back to exactly the original amount.
 *
 * The naive version — divide, round each part, hand them out — is wrong twice over.
 * Rounding each part up leaks money the system does not have; rounding each part
 * down leaves orphan cents that never land in any account, and in a double-entry
 * ledger an orphan cent is a transaction that does not sum to zero.
 *
 * So: truncate every share toward zero, which guarantees the leftover has the same
 * sign as the total and is smaller than the number of recipients, then hand the
 * leftover out one minor unit at a time.
 *
 * The distribution is *deterministic and biased*: the earliest recipients get the
 * extra unit, every time. Deterministic matters (the same input has to produce the
 * same postings on a retry); fair does not, at this layer. If a product ever needs
 * fairness across repeated splits it has to rotate the starting index and persist
 * where it stopped, which is state, which does not belong in a value object.
 */
export function allocate<C extends CurrencyCode>(
  value: Money<C>,
  ratios: readonly (bigint | number)[],
): Money<C>[] {
  if (ratios.length === 0) {
    throw new AllocationError('Cannot allocate across zero recipients');
  }

  const weights = ratios.map(toRatio);
  const totalWeight = weights.reduce((acc, weight) => acc + weight, 0n);
  if (totalWeight === 0n) {
    throw new AllocationError('Ratios must not all be zero');
  }

  // Truncation toward zero, which is what bigint `/` already does. Each share is
  // therefore at most one minor unit short in absolute value, and only for weights
  // greater than zero.
  const shares = weights.map((weight) => (value.amount * weight) / totalWeight);
  const distributed = shares.reduce((acc, share) => acc + share, 0n);

  let remainder = value.amount - distributed;
  const step = remainder < 0n ? -1n : 1n;

  // |remainder| < number of non-zero weights, so this terminates well before the
  // wrap-around. The modulo is there so a future change to the truncation cannot
  // turn a bug into an infinite loop.
  for (let index = 0; remainder !== 0n; index = (index + 1) % shares.length) {
    const weight = weights[index];
    const share = shares[index];
    if (weight === undefined || share === undefined || weight === 0n) {
      continue;
    }
    // A zero weight asked for nothing and gets nothing, not even the leftover.
    shares[index] = share + step;
    remainder -= step;
  }

  return shares.map((share) => fromMinorUnits(share, value.currency));
}

/** Even split into `parts` recipients. The remainder still lands on the first ones. */
export function split<C extends CurrencyCode>(value: Money<C>, parts: number): Money<C>[] {
  if (!Number.isSafeInteger(parts) || parts <= 0) {
    throw new AllocationError(`Parts must be a positive integer, got ${parts}`);
  }
  return allocate(value, new Array<bigint>(parts).fill(1n));
}
