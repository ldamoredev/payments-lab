import { describe, expect, it } from 'vitest';

import { format, fromMinorUnits, toDecimalString } from '../src';

describe('toDecimalString', () => {
  it('places the point where the currency says it goes', () => {
    expect(toDecimalString(fromMinorUnits(1234n, 'USD'))).toBe('12.34');
    expect(toDecimalString(fromMinorUnits(1234n, 'JPY'))).toBe('1234');
    expect(toDecimalString(fromMinorUnits(1234n, 'KWD'))).toBe('1.234');
  });

  it('pads the fraction instead of dropping leading zeros', () => {
    expect(toDecimalString(fromMinorUnits(5n, 'USD'))).toBe('0.05');
    expect(toDecimalString(fromMinorUnits(5n, 'KWD'))).toBe('0.005');
    expect(toDecimalString(fromMinorUnits(0n, 'USD'))).toBe('0.00');
  });

  it('keeps the sign on the outside', () => {
    expect(toDecimalString(fromMinorUnits(-5n, 'USD'))).toBe('-0.05');
    expect(toDecimalString(fromMinorUnits(-1234n, 'USD'))).toBe('-12.34');
    expect(toDecimalString(fromMinorUnits(-1234n, 'JPY'))).toBe('-1234');
  });

  it('does not lose digits past what a double can hold', () => {
    // 2^53 + 1 cents. Any implementation that divides through Number renders this
    // wrong, and renders it wrong in a statement nobody re-checks by hand.
    expect(toDecimalString(fromMinorUnits(9007199254740993n, 'USD'))).toBe('90071992547409.93');
  });
});

describe('format', () => {
  it('is code, space, amount — for logs, not for humans', () => {
    expect(format(fromMinorUnits(1234n, 'USD'))).toBe('USD 12.34');
    expect(format(fromMinorUnits(-1234n, 'ARS'))).toBe('ARS -12.34');
  });
});
