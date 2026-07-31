import { describe, expect, it } from 'vitest';

import {
  CurrencyMismatchError,
  InvalidAmountError,
  UnknownCurrencyError,
  abs,
  add,
  compare,
  equals,
  fromDecimalString,
  fromMinorUnits,
  isNegative,
  isZero,
  multiply,
  negate,
  parseMoney,
  subtract,
  sum,
  toMinorUnitsString,
  zero,
} from '../src';
import { percent, rate } from '../src/rate';

describe('construction', () => {
  it('takes minor units, not major ones', () => {
    expect(fromMinorUnits(1250n, 'USD').amount).toBe(1250n);
    expect(fromMinorUnits(1250, 'USD').amount).toBe(1250n);
  });

  it('refuses a fractional minor unit instead of rounding it', () => {
    // Half a cent is not an amount of money, it is an unmade decision.
    expect(() => fromMinorUnits(12.5, 'USD')).toThrow(InvalidAmountError);
  });

  it('refuses a number that already lost precision', () => {
    expect(() => fromMinorUnits(Number.MAX_SAFE_INTEGER + 2, 'USD')).toThrow(InvalidAmountError);
  });

  it('refuses a currency it does not know the exponent of', () => {
    expect(() => fromMinorUnits(1n, 'XYZ' as 'USD')).toThrow(UnknownCurrencyError);
  });

  it('is frozen', () => {
    const value = fromMinorUnits(100n, 'USD') as { amount: bigint };
    expect(() => {
      value.amount = 999n;
    }).toThrow();
  });
});

describe('decimal parsing is driven by the currency exponent', () => {
  it('scales two-digit currencies', () => {
    expect(fromDecimalString('12.34', 'USD').amount).toBe(1234n);
    expect(fromDecimalString('12.3', 'USD').amount).toBe(1230n);
    expect(fromDecimalString('12', 'USD').amount).toBe(1200n);
    expect(fromDecimalString('-0.05', 'USD').amount).toBe(-5n);
  });

  it('treats JPY as having no minor unit at all', () => {
    expect(fromDecimalString('1234', 'JPY').amount).toBe(1234n);
    // The bug this catches: multiplying by 100 out of habit and charging a
    // customer a hundred times the price.
    expect(() => fromDecimalString('12.34', 'JPY')).toThrow(InvalidAmountError);
  });

  it('gives KWD three digits', () => {
    expect(fromDecimalString('1.234', 'KWD').amount).toBe(1234n);
    expect(fromDecimalString('1.2', 'KWD').amount).toBe(1200n);
    expect(() => fromDecimalString('1.2345', 'KWD')).toThrow(InvalidAmountError);
  });

  it('rejects anything that is not a decimal literal', () => {
    for (const bad of ['', '1e3', '.5', '1.', 'twelve', '1,5', ' 1.00']) {
      expect(() => fromDecimalString(bad, 'USD'), bad).toThrow(InvalidAmountError);
    }
  });
});

describe('the database boundary', () => {
  it('accepts the string that pg returns for a BIGINT', () => {
    // node-postgres hands BIGINT back as a string exactly so it does not round it
    // through a double. Taking that string is the normal path, not an edge case.
    const value = parseMoney('9007199254740993', 'USD');
    expect(value.amount).toBe(9007199254740993n);
    expect(toMinorUnitsString(value)).toBe('9007199254740993');
  });

  it('validates the currency column, which is only a CHAR(3)', () => {
    expect(() => parseMoney('100', 'usd')).toThrow(UnknownCurrencyError);
    expect(() => parseMoney('100', null)).toThrow(UnknownCurrencyError);
  });

  it('rejects a non-integer string', () => {
    expect(() => parseMoney('12.34', 'USD')).toThrow(InvalidAmountError);
  });
});

describe('arithmetic', () => {
  const ten = fromDecimalString('10.00', 'USD');
  const three = fromDecimalString('3.00', 'USD');

  it('adds and subtracts exactly', () => {
    expect(add(ten, three).amount).toBe(1300n);
    expect(subtract(ten, three).amount).toBe(700n);
    expect(subtract(three, ten).amount).toBe(-700n);
  });

  it('sums an empty list into a typed zero', () => {
    expect(equals(sum([], 'USD'), zero('USD'))).toBe(true);
  });

  it('refuses to mix currencies at runtime', () => {
    // The compiler already blocks this (see the type-level test below); this is the
    // backstop for values that came out of a database row.
    const ars = parseMoney('1000', 'ARS');
    const usd = parseMoney('1000', 'USD');
    expect(() => add(usd, ars)).toThrow(CurrencyMismatchError);
  });

  it('negates and takes absolute value', () => {
    expect(negate(ten).amount).toBe(-1000n);
    expect(abs(negate(ten)).amount).toBe(1000n);
    expect(isNegative(negate(ten))).toBe(true);
    expect(isZero(subtract(ten, ten))).toBe(true);
  });

  it('orders amounts', () => {
    expect(compare(three, ten)).toBe(-1);
    expect(compare(ten, three)).toBe(1);
    expect(compare(ten, ten)).toBe(0);
    expect(equals(ten, fromMinorUnits(1000n, 'USD'))).toBe(true);
  });
});

describe('multiplication', () => {
  it('is exact for integer scalars', () => {
    const value = fromDecimalString('19.99', 'USD');
    expect(multiply(value, 3).amount).toBe(5997n);
    expect(multiply(value, 3n).amount).toBe(5997n);
  });

  it('rejects a float factor and says what to use instead', () => {
    const value = fromDecimalString('100.00', 'USD');
    expect(() => multiply(value, 0.0295)).toThrow(InvalidAmountError);
    expect(() => multiply(value, 0.0295)).toThrow(/rate\(/);
  });

  it('applies a percentage as an exact rational', () => {
    const value = fromDecimalString('100.00', 'USD');
    // 2.95% of USD 100.00 is exactly USD 2.95, no rounding involved.
    expect(multiply(value, percent('2.95')).amount).toBe(295n);
  });

  it('rounds half to even by default', () => {
    const five = fromMinorUnits(5n, 'USD');
    const seven = fromMinorUnits(7n, 'USD');

    // 2.5 -> 2 (2 is even), 3.5 -> 4 (3 is odd). Ties cancel instead of drifting.
    expect(multiply(five, rate('0.5')).amount).toBe(2n);
    expect(multiply(seven, rate('0.5')).amount).toBe(4n);
  });

  it('rounds half away from zero when asked', () => {
    const five = fromMinorUnits(5n, 'USD');
    expect(multiply(five, rate('0.5'), { rounding: 'half-up' }).amount).toBe(3n);
    expect(multiply(negate(five), rate('0.5'), { rounding: 'half-up' }).amount).toBe(-3n);
  });

  it('truncates toward zero when asked, on both sides of zero', () => {
    const nine = fromMinorUnits(9n, 'USD');
    expect(multiply(nine, rate('0.5'), { rounding: 'toward-zero' }).amount).toBe(4n);
    expect(multiply(negate(nine), rate('0.5'), { rounding: 'toward-zero' }).amount).toBe(-4n);
  });
});
