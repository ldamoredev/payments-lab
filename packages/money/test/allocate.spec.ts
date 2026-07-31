import { describe, expect, it } from 'vitest';

import { AllocationError, Money } from '../src';

const minorUnits = (parts: readonly Money[]): bigint[] => parts.map((part) => part.amount);

describe('allocate', () => {
  it('splits 5 cents 30/70 without losing one', () => {
    // Fowler's example. 5 * 3/10 = 1.5 and 5 * 7/10 = 3.5; naive rounding gives
    // either 2+4=6 or 1+3=4, and both are wrong.
    expect(minorUnits(Money.fromDecimal('0.05', 'USD').allocate([3, 7]))).toEqual([2n, 3n]);
  });

  it('hands the indivisible remainder to the earliest recipients', () => {
    expect(minorUnits(Money.of(10n, 'USD').split(3))).toEqual([4n, 3n, 3n]);
    expect(minorUnits(Money.of(1n, 'USD').split(3))).toEqual([1n, 0n, 0n]);
  });

  it('keeps the invariant on negative amounts too', () => {
    // A refund is allocated the same way a charge is. The leftover moves in the
    // direction of the total, not always upward.
    expect(minorUnits(Money.of(-10n, 'USD').split(3))).toEqual([-4n, -3n, -3n]);
  });

  it('gives nothing to a zero weight, not even the leftover', () => {
    expect(minorUnits(Money.of(3n, 'USD').allocate([1, 0, 1]))).toEqual([2n, 0n, 1n]);
  });

  it('works on a currency with no minor unit', () => {
    expect(minorUnits(Money.fromDecimal('100', 'JPY').allocate([1, 1, 1]))).toEqual([
      34n,
      33n,
      33n,
    ]);
  });

  it('preserves the currency on every part', () => {
    for (const part of Money.of(7n, 'KWD').split(2)) {
      expect(part.code).toBe('KWD');
    }
  });

  it('does not mutate the receiver', () => {
    const original = Money.of(10n, 'USD');
    original.split(3);
    expect(original.amount).toBe(10n);
  });

  it('rejects the inputs that have no correct answer', () => {
    const ten = Money.of(10n, 'USD');

    expect(() => ten.allocate([])).toThrow(AllocationError);
    expect(() => ten.allocate([0, 0])).toThrow(AllocationError);
    expect(() => ten.allocate([1, -1])).toThrow(AllocationError);
    expect(() => ten.allocate([1, 0.5])).toThrow(AllocationError);
    expect(() => ten.split(0)).toThrow(AllocationError);
  });
});
