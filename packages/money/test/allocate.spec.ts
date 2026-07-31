import { describe, expect, it } from 'vitest';

import { AllocationError, allocate, fromDecimalString, fromMinorUnits, split } from '../src';

const minor = (values: readonly { amount: bigint }[]): bigint[] => values.map((v) => v.amount);

describe('allocate', () => {
  it('splits 5 cents 30/70 without losing one', () => {
    // Fowler's example. 5 * 3/10 = 1.5 and 5 * 7/10 = 3.5; naive rounding gives
    // either 2+4=6 or 1+3=4, and both are wrong.
    const result = allocate(fromDecimalString('0.05', 'USD'), [3, 7]);
    expect(minor(result)).toEqual([2n, 3n]);
  });

  it('hands the indivisible remainder to the earliest recipients', () => {
    expect(minor(split(fromMinorUnits(10n, 'USD'), 3))).toEqual([4n, 3n, 3n]);
    expect(minor(split(fromMinorUnits(1n, 'USD'), 3))).toEqual([1n, 0n, 0n]);
  });

  it('keeps the invariant on negative amounts too', () => {
    // A refund is allocated the same way a charge is. The leftover moves in the
    // direction of the total, not always upward.
    const result = split(fromMinorUnits(-10n, 'USD'), 3);
    expect(minor(result)).toEqual([-4n, -3n, -3n]);
  });

  it('gives nothing to a zero weight, not even the leftover', () => {
    const result = allocate(fromMinorUnits(3n, 'USD'), [1, 0, 1]);
    expect(minor(result)).toEqual([2n, 0n, 1n]);
  });

  it('works on a currency with no minor unit', () => {
    const result = allocate(fromDecimalString('100', 'JPY'), [1, 1, 1]);
    expect(minor(result)).toEqual([34n, 33n, 33n]);
  });

  it('preserves the currency on every part', () => {
    for (const part of split(fromMinorUnits(7n, 'KWD'), 2)) {
      expect(part.currency).toBe('KWD');
    }
  });

  it('rejects the inputs that have no correct answer', () => {
    const ten = fromMinorUnits(10n, 'USD');
    expect(() => allocate(ten, [])).toThrow(AllocationError);
    expect(() => allocate(ten, [0, 0])).toThrow(AllocationError);
    expect(() => allocate(ten, [1, -1])).toThrow(AllocationError);
    expect(() => allocate(ten, [1, 0.5])).toThrow(AllocationError);
    expect(() => split(ten, 0)).toThrow(AllocationError);
  });
});
