import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CURRENCY_CODES,
  type CurrencyCode,
  add,
  allocate,
  compare,
  divideRounded,
  fromDecimalString,
  fromMinorUnits,
  multiply,
  negate,
  ratio,
  subtract,
  toDecimalString,
} from '../src';

/**
 * Property-based tests, because the bugs in money code are not in the happy path.
 * `allocate` with [3, 7] is easy to get right by hand; `allocate` of a nine-digit
 * negative amount across eleven lopsided weights is not, and that is exactly the
 * shape of input a marketplace split produces in production.
 */

const anyCurrency: fc.Arbitrary<CurrencyCode> = fc.constantFrom(...CURRENCY_CODES);

// Wider than any real balance, and deliberately past 2^53 so a `number` sneaking
// into the implementation would show up here.
const anyAmount = fc.bigInt({ min: -(10n ** 18n), max: 10n ** 18n });

const anyMoney = fc
  .tuple(anyAmount, anyCurrency)
  .map(([amount, currency]) => fromMinorUnits(amount, currency));

const anyWeights = fc
  .array(fc.bigInt({ min: 0n, max: 10n ** 6n }), { minLength: 1, maxLength: 12 })
  .filter((weights) => weights.some((weight) => weight > 0n));

describe('allocate — the property that matters', () => {
  it('never loses or invents a minor unit', () => {
    fc.assert(
      fc.property(anyMoney, anyWeights, (value, weights) => {
        const parts = allocate(value, weights);
        const total = parts.reduce((acc, part) => acc + part.amount, 0n);

        expect(total).toBe(value.amount);
        expect(parts).toHaveLength(weights.length);
      }),
      { numRuns: 2000 },
    );
  });

  it('never hands a part the opposite sign to the total', () => {
    // Otherwise a split of a charge could produce a credit posting, which the
    // ledger would happily accept: it still sums to zero.
    fc.assert(
      fc.property(anyMoney, anyWeights, (value, weights) => {
        for (const part of allocate(value, weights)) {
          if (value.amount >= 0n) expect(part.amount >= 0n).toBe(true);
          else expect(part.amount <= 0n).toBe(true);
        }
      }),
    );
  });

  it('keeps every part within one minor unit of its exact share', () => {
    // The sum invariant alone does not forbid a stupid allocator that gives
    // everything to the first recipient and zero to the rest. This is the property
    // that says the split is actually proportional.
    //
    // The bound is one whole unit and not less: a recipient whose exact share was
    // already a round number can still be handed a leftover unit, because the
    // leftover is distributed by position, not by who rounded down hardest.
    fc.assert(
      fc.property(anyMoney, anyWeights, (value, weights) => {
        const totalWeight = weights.reduce((acc, weight) => acc + weight, 0n);
        const parts = allocate(value, weights);

        parts.forEach((part, index) => {
          const weight = weights[index] ?? 0n;
          // Cross-multiplied so the comparison stays in integers:
          //   |part - amount*weight/totalWeight| <= 1
          const difference = part.amount * totalWeight - value.amount * weight;
          expect(difference <= totalWeight && difference >= -totalWeight).toBe(true);
        });
      }),
    );
  });

  it('gives a zero weight exactly zero', () => {
    fc.assert(
      fc.property(anyMoney, anyWeights, (value, weights) => {
        allocate(value, weights).forEach((part, index) => {
          if (weights[index] === 0n) expect(part.amount).toBe(0n);
        });
      }),
    );
  });
});

describe('arithmetic properties', () => {
  const sameCurrencyPair = anyCurrency.chain((currency) =>
    fc.tuple(
      anyAmount.map((amount) => fromMinorUnits(amount, currency)),
      anyAmount.map((amount) => fromMinorUnits(amount, currency)),
    ),
  );

  it('subtract undoes add', () => {
    fc.assert(
      fc.property(sameCurrencyPair, ([left, right]) => {
        expect(subtract(add(left, right), right).amount).toBe(left.amount);
      }),
    );
  });

  it('add commutes', () => {
    fc.assert(
      fc.property(sameCurrencyPair, ([left, right]) => {
        expect(add(left, right).amount).toBe(add(right, left).amount);
      }),
    );
  });

  it('compare is antisymmetric', () => {
    fc.assert(
      fc.property(sameCurrencyPair, ([left, right]) => {
        // Written as a sum, not as `toBe(-compare(...))`: negating a comparator that
        // returned 0 gives -0, and `Object.is(0, -0)` is false, so the obvious
        // spelling of this property fails only on the equal-amounts case. Found by
        // fast-check on about the tenth run, which is the entire pitch for
        // property-based testing.
        expect(compare(left, right) + compare(right, left)).toBe(0);
        expect(compare(left, right)).toBe(
          left.amount === right.amount ? 0 : left.amount < right.amount ? -1 : 1,
        );
      }),
    );
  });

  it('negation is its own inverse', () => {
    fc.assert(
      fc.property(anyMoney, (value) => {
        expect(negate(negate(value)).amount).toBe(value.amount);
      }),
    );
  });
});

describe('rounding properties', () => {
  const anyDenominator = fc.bigInt({ min: 1n, max: 10n ** 9n });

  it('never moves the result by a whole unit', () => {
    fc.assert(
      fc.property(
        anyAmount,
        anyDenominator,
        fc.constantFrom('half-even' as const, 'half-up' as const, 'toward-zero' as const),
        (numerator, denominator, mode) => {
          const rounded = divideRounded(numerator, denominator, mode);
          const error = numerator - rounded * denominator;
          expect(error < denominator && error > -denominator).toBe(true);
        },
      ),
    );
  });

  it('is exact whenever the division is exact', () => {
    fc.assert(
      fc.property(anyAmount, anyDenominator, (quotient, denominator) => {
        const exact = quotient * denominator;
        for (const mode of ['half-even', 'half-up', 'toward-zero'] as const) {
          expect(divideRounded(exact, denominator, mode)).toBe(quotient);
        }
      }),
    );
  });

  it('half-even and half-up only ever disagree by one, and only on a tie', () => {
    fc.assert(
      fc.property(anyAmount, anyDenominator, (numerator, denominator) => {
        const even = divideRounded(numerator, denominator, 'half-even');
        const up = divideRounded(numerator, denominator, 'half-up');
        const isTie = 2n * (numerator % denominator) === denominator || 2n * (numerator % denominator) === -denominator;
        if (!isTie) expect(even).toBe(up);
        else expect(even === up || even === up - 1n || even === up + 1n).toBe(true);
      }),
    );
  });

  it('multiplying by 1 is the identity under every rounding mode', () => {
    fc.assert(
      fc.property(anyMoney, (value) => {
        for (const mode of ['half-even', 'half-up', 'toward-zero'] as const) {
          expect(multiply(value, ratio(7n, 7n), { rounding: mode }).amount).toBe(value.amount);
        }
      }),
    );
  });
});

describe('formatting round-trips', () => {
  it('parses back to the same amount, whatever the exponent', () => {
    fc.assert(
      fc.property(anyMoney, (value) => {
        const parsed = fromDecimalString(toDecimalString(value), value.currency);
        expect(parsed.amount).toBe(value.amount);
      }),
    );
  });
});
