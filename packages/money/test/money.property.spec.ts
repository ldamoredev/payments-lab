import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { Currency, type CurrencyCode, Money, Rate, RoundingMode } from '../src';

/**
 * Property-based tests, because the bugs in money code are not on the happy path.
 * `allocate([3, 7])` is easy to get right by hand; allocating a nine-digit negative
 * amount across eleven lopsided weights is not, and that is the shape of input a
 * marketplace split actually produces.
 */

const anyCurrency: fc.Arbitrary<CurrencyCode> = fc.constantFrom(
  ...Currency.all().map((currency) => currency.code),
);

// Wider than any real balance, and deliberately past 2^53 so a `number` sneaking
// into the implementation would show up here.
const anyAmount = fc.bigInt({ min: -(10n ** 18n), max: 10n ** 18n });

const anyMoney = fc
  .tuple(anyAmount, anyCurrency)
  .map(([amount, currency]) => Money.of(amount, currency));

const anyWeights = fc
  .array(fc.bigInt({ min: 0n, max: 10n ** 6n }), { minLength: 1, maxLength: 12 })
  .filter((weights) => weights.some((weight) => weight > 0n));

const allRoundingModes = [RoundingMode.halfEven, RoundingMode.halfUp, RoundingMode.towardZero];

describe('allocate — the property that matters', () => {
  it('never loses or invents a minor unit', () => {
    fc.assert(
      fc.property(anyMoney, anyWeights, (value, weights) => {
        const parts = value.allocate(weights);
        const total = parts.reduce((sum, part) => sum + part.amount, 0n);

        expect(total).toBe(value.amount);
        expect(parts).toHaveLength(weights.length);
      }),
      { numRuns: 2000 },
    );
  });

  it('never hands a part the opposite sign to the total', () => {
    // Otherwise a split of a charge could produce a credit posting, and the ledger
    // would happily accept it: it still sums to zero.
    fc.assert(
      fc.property(anyMoney, anyWeights, (value, weights) => {
        for (const part of value.allocate(weights)) {
          if (value.isNegative()) expect(part.amount <= 0n).toBe(true);
          else expect(part.amount >= 0n).toBe(true);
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
        const totalWeight = weights.reduce((sum, weight) => sum + weight, 0n);

        value.allocate(weights).forEach((part, index) => {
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
        value.allocate(weights).forEach((part, index) => {
          if (weights[index] === 0n) expect(part.amount).toBe(0n);
        });
      }),
    );
  });
});

describe('arithmetic properties', () => {
  const sameCurrencyPair = anyCurrency.chain((currency) =>
    fc.tuple(
      anyAmount.map((amount) => Money.of(amount, currency)),
      anyAmount.map((amount) => Money.of(amount, currency)),
    ),
  );

  it('subtract undoes add', () => {
    fc.assert(
      fc.property(sameCurrencyPair, ([left, right]) => {
        expect(left.add(right).subtract(right).amount).toBe(left.amount);
      }),
    );
  });

  it('add commutes', () => {
    fc.assert(
      fc.property(sameCurrencyPair, ([left, right]) => {
        expect(left.add(right).amount).toBe(right.add(left).amount);
      }),
    );
  });

  it('compareTo is antisymmetric', () => {
    fc.assert(
      fc.property(sameCurrencyPair, ([left, right]) => {
        // Written as a sum, not as `toBe(-right.compareTo(left))`: negating a
        // comparator that returned 0 gives -0, and `Object.is(0, -0)` is false, so
        // the obvious spelling of this property fails only on the equal-amounts
        // case. Found by fast-check on about the tenth run, which is the entire
        // pitch for property-based testing.
        expect(left.compareTo(right) + right.compareTo(left)).toBe(0);
        expect(left.compareTo(right)).toBe(
          left.amount === right.amount ? 0 : left.amount < right.amount ? -1 : 1,
        );
      }),
    );
  });

  it('negation is its own inverse', () => {
    fc.assert(
      fc.property(anyMoney, (value) => {
        expect(value.negated().negated().equals(value)).toBe(true);
      }),
    );
  });
});

describe('rounding properties', () => {
  const anyDenominator = fc.bigInt({ min: 1n, max: 10n ** 9n });
  const anyRoundingMode = fc.constantFrom(...allRoundingModes);

  it('never moves the result by a whole unit', () => {
    fc.assert(
      fc.property(anyAmount, anyDenominator, anyRoundingMode, (numerator, denominator, mode) => {
        const rounded = mode.divide(numerator, denominator);
        const error = numerator - rounded * denominator;

        expect(error < denominator && error > -denominator).toBe(true);
      }),
    );
  });

  it('is exact whenever the division is exact', () => {
    fc.assert(
      fc.property(anyAmount, anyDenominator, (quotient, denominator) => {
        const exact = quotient * denominator;
        for (const mode of allRoundingModes) {
          expect(mode.divide(exact, denominator)).toBe(quotient);
        }
      }),
    );
  });

  it('half-even and half-up only ever disagree on a tie, and only by one', () => {
    fc.assert(
      fc.property(anyAmount, anyDenominator, (numerator, denominator) => {
        const even = RoundingMode.halfEven.divide(numerator, denominator);
        const up = RoundingMode.halfUp.divide(numerator, denominator);
        const doubledRemainder = 2n * (numerator % denominator);
        const isTie = doubledRemainder === denominator || doubledRemainder === -denominator;

        if (!isTie) expect(even).toBe(up);
        else expect(even === up || even === up - 1n || even === up + 1n).toBe(true);
      }),
    );
  });

  it('multiplying by one is the identity under every rounding mode', () => {
    fc.assert(
      fc.property(anyMoney, (value) => {
        for (const mode of allRoundingModes) {
          expect(value.multiply(Rate.one, mode).equals(value)).toBe(true);
        }
      }),
    );
  });
});

describe('rate composition', () => {
  const anyRate = fc
    .tuple(fc.bigInt({ min: -(10n ** 6n), max: 10n ** 6n }), fc.bigInt({ min: 1n, max: 10n ** 6n }))
    .map(([numerator, denominator]) => Rate.ratio(numerator, denominator));

  it('is exact, so composition is associative and commutative', () => {
    fc.assert(
      fc.property(anyRate, anyRate, anyRate, (first, second, third) => {
        expect(first.times(second).equals(second.times(first))).toBe(true);
        expect(first.times(second).times(third).equals(first.times(second.times(third)))).toBe(
          true,
        );
        expect(first.times(Rate.one).equals(first)).toBe(true);
      }),
    );
  });

  it('always keeps the denominator positive and the fraction reduced', () => {
    fc.assert(
      fc.property(anyRate, anyRate, (first, second) => {
        const composed = first.times(second);
        expect(composed.denominator > 0n).toBe(true);

        // Reduced means the only common divisor left is 1, so multiplying the two
        // sides back up cannot shrink further.
        const reduced = Rate.ratio(composed.numerator, composed.denominator);
        expect(reduced.equals(composed)).toBe(true);
      }),
    );
  });
});

describe('formatting round-trips', () => {
  it('parses back to the same amount, whatever the exponent', () => {
    fc.assert(
      fc.property(anyMoney, (value) => {
        expect(Money.fromDecimal(value.toDecimalString(), value.code).equals(value)).toBe(true);
      }),
    );
  });

  it('survives JSON, which is the boundary bigint would otherwise break', () => {
    fc.assert(
      fc.property(anyMoney, (value) => {
        const parsed: unknown = JSON.parse(JSON.stringify(value));
        const { amount, currency } = parsed as { amount: string; currency: string };

        expect(Money.parse(amount, currency).equals(value)).toBe(true);
      }),
    );
  });
});
