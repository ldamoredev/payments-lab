import { describe, expect, it } from 'vitest';

import {
  CurrencyMismatchError,
  InvalidAmountError,
  Money,
  Rate,
  RoundingMode,
  UnknownCurrencyError,
} from '../src';

describe('construction', () => {
  it('takes minor units, not major ones', () => {
    expect(Money.of(1250n, 'USD').amount).toBe(1250n);
    expect(Money.of(1250, 'USD').amount).toBe(1250n);
  });

  it('refuses a fractional minor unit instead of rounding it', () => {
    // Half a cent is not an amount of money, it is an unmade decision.
    expect(() => Money.of(12.5, 'USD')).toThrow(InvalidAmountError);
  });

  it('refuses a number that already lost precision', () => {
    expect(() => Money.of(Number.MAX_SAFE_INTEGER + 2, 'USD')).toThrow(InvalidAmountError);
  });

  it('refuses a currency it does not know the exponent of', () => {
    expect(() => Money.of(1n, 'XYZ' as 'USD')).toThrow(UnknownCurrencyError);
  });

  it('is frozen, so no operation can mutate the receiver', () => {
    const value = Money.of(100n, 'USD') as { amount: bigint };
    expect(() => {
      value.amount = 999n;
    }).toThrow();
  });

  it('returns a new instance from every operation', () => {
    const original = Money.of(100n, 'USD');
    const result = original.add(Money.of(1n, 'USD'));

    expect(result).not.toBe(original);
    expect(original.amount).toBe(100n);
  });
});

describe('decimal parsing is driven by the currency exponent', () => {
  it('scales two-digit currencies', () => {
    expect(Money.fromDecimal('12.34', 'USD').amount).toBe(1234n);
    expect(Money.fromDecimal('12.3', 'USD').amount).toBe(1230n);
    expect(Money.fromDecimal('12', 'USD').amount).toBe(1200n);
    expect(Money.fromDecimal('-0.05', 'USD').amount).toBe(-5n);
  });

  it('treats JPY as having no minor unit at all', () => {
    expect(Money.fromDecimal('1234', 'JPY').amount).toBe(1234n);
    // The bug this catches: multiplying by 100 out of habit and charging a
    // customer a hundred times the price.
    expect(() => Money.fromDecimal('12.34', 'JPY')).toThrow(InvalidAmountError);
  });

  it('gives KWD three digits', () => {
    expect(Money.fromDecimal('1.234', 'KWD').amount).toBe(1234n);
    expect(Money.fromDecimal('1.2', 'KWD').amount).toBe(1200n);
    expect(() => Money.fromDecimal('1.2345', 'KWD')).toThrow(InvalidAmountError);
  });

  it('rejects anything that is not a decimal literal', () => {
    for (const bad of ['', '1e3', '.5', '1.', 'twelve', '1,5', ' 1.00']) {
      expect(() => Money.fromDecimal(bad, 'USD'), bad).toThrow(InvalidAmountError);
    }
  });
});

describe('the database boundary', () => {
  it('accepts the string that pg returns for a BIGINT', () => {
    // node-postgres hands BIGINT back as a string exactly so it does not round it
    // through a double. Taking that string is the normal path, not an edge case.
    const value = Money.parse('9007199254740993', 'USD');

    expect(value.amount).toBe(9007199254740993n);
    expect(value.toMinorUnitsString()).toBe('9007199254740993');
  });

  it('validates the currency column, which is only a CHAR(3)', () => {
    expect(() => Money.parse('100', 'usd')).toThrow(UnknownCurrencyError);
    expect(() => Money.parse('100', null)).toThrow(UnknownCurrencyError);
  });

  it('rejects a non-integer string', () => {
    expect(() => Money.parse('12.34', 'USD')).toThrow(InvalidAmountError);
  });

  it('serialises to minor units, never to a decimal number', () => {
    const value = Money.of(1234n, 'USD');

    // Without toJSON this line throws: JSON.stringify does not know about bigint.
    expect(JSON.stringify({ price: value })).toBe('{"price":{"amount":"1234","currency":"USD"}}');
    expect(Money.parse(value.toJSON().amount, value.toJSON().currency).equals(value)).toBe(true);
  });
});

describe('arithmetic', () => {
  const ten = Money.fromDecimal('10.00', 'USD');
  const three = Money.fromDecimal('3.00', 'USD');

  it('adds and subtracts exactly', () => {
    expect(ten.add(three).amount).toBe(1300n);
    expect(ten.subtract(three).amount).toBe(700n);
    expect(three.subtract(ten).amount).toBe(-700n);
  });

  it('sums an empty list into a typed zero', () => {
    expect(Money.sum([], 'USD').equals(Money.zero('USD'))).toBe(true);
    expect(Money.sum([ten, three], 'USD').amount).toBe(1300n);
  });

  it('refuses to mix currencies at runtime', () => {
    // The compiler already blocks this (see types.spec.ts); this is the backstop
    // for values that came out of a database row with no type at all.
    const ars = Money.parse('1000', 'ARS');
    const usd = Money.parse('1000', 'USD');

    expect(() => usd.add(ars)).toThrow(CurrencyMismatchError);
    expect(() => usd.compareTo(ars)).toThrow(CurrencyMismatchError);
  });

  it('answers equality across currencies instead of throwing', () => {
    // Unlike compareTo: "same amount of money?" always has an answer.
    expect(Money.parse('1000', 'USD').equals(Money.parse('1000', 'ARS'))).toBe(false);
  });

  it('negates and takes absolute value', () => {
    expect(ten.negated().amount).toBe(-1000n);
    expect(ten.negated().absolute().amount).toBe(1000n);
    expect(ten.negated().isNegative()).toBe(true);
    expect(ten.subtract(ten).isZero()).toBe(true);
    expect(ten.isPositive()).toBe(true);
  });

  it('orders amounts', () => {
    expect(three.compareTo(ten)).toBe(-1);
    expect(ten.compareTo(three)).toBe(1);
    expect(ten.compareTo(ten)).toBe(0);
    expect(ten.equals(Money.of(1000n, 'USD'))).toBe(true);
  });
});

describe('multiplication', () => {
  it('is exact for integer scalars', () => {
    const value = Money.fromDecimal('19.99', 'USD');

    expect(value.multiply(3).amount).toBe(5997n);
    expect(value.multiply(3n).amount).toBe(5997n);
  });

  it('rejects a float factor and says what to use instead', () => {
    const value = Money.fromDecimal('100.00', 'USD');

    expect(() => value.multiply(0.0295)).toThrow(InvalidAmountError);
    expect(() => value.multiply(0.0295)).toThrow(/Rate\.of\(/);
  });

  it('applies a percentage as an exact rational', () => {
    const value = Money.fromDecimal('100.00', 'USD');

    // 2.95% of USD 100.00 is exactly USD 2.95, no rounding involved.
    expect(value.multiply(Rate.percent('2.95')).amount).toBe(295n);
  });

  it('rounds half to even by default', () => {
    // 2.5 -> 2 (2 is even), 3.5 -> 4 (3 is odd). Ties cancel instead of drifting.
    expect(Money.of(5n, 'USD').multiply(Rate.of('0.5')).amount).toBe(2n);
    expect(Money.of(7n, 'USD').multiply(Rate.of('0.5')).amount).toBe(4n);
  });

  it('rounds half away from zero when asked', () => {
    const five = Money.of(5n, 'USD');

    expect(five.multiply(Rate.of('0.5'), RoundingMode.halfUp).amount).toBe(3n);
    expect(five.negated().multiply(Rate.of('0.5'), RoundingMode.halfUp).amount).toBe(-3n);
  });

  it('truncates toward zero when asked, on both sides of zero', () => {
    const nine = Money.of(9n, 'USD');

    expect(nine.multiply(Rate.of('0.5'), RoundingMode.towardZero).amount).toBe(4n);
    expect(nine.negated().multiply(Rate.of('0.5'), RoundingMode.towardZero).amount).toBe(-4n);
  });

  it('composes rates so a chain of fees rounds once, not twice', () => {
    // A 2.95% PSP fee, and then a 1.5% platform cut on top of it.
    const psp = Rate.percent('2.95');
    const platform = Rate.percent('1.5');
    const charge = Money.fromDecimal('11.30', 'USD');

    // Step by step: 1130 * 59/2000 = 33.335 -> 33, then 33 * 3/200 = 0.495 -> 0.
    expect(charge.multiply(psp).multiply(platform).amount).toBe(0n);

    // Composed: 1130 * 177/400000 = 0.500025 -> 1. The stepwise version threw away
    // the 0.335 that pushed the real result over the halfway mark. One cent on one
    // charge; a systematic under-collection across a month of them.
    expect(charge.multiply(psp.times(platform)).amount).toBe(1n);

    // Composition itself is exact and order-independent.
    expect(psp.times(platform).equals(platform.times(psp))).toBe(true);
    expect(psp.times(Rate.one).equals(psp)).toBe(true);
  });
});
