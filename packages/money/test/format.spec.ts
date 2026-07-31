import { describe, expect, it } from 'vitest';

import { Money } from '../src';

describe('toDecimalString', () => {
  it('places the point where the currency says it goes', () => {
    expect(Money.of(1234n, 'USD').toDecimalString()).toBe('12.34');
    expect(Money.of(1234n, 'JPY').toDecimalString()).toBe('1234');
    expect(Money.of(1234n, 'KWD').toDecimalString()).toBe('1.234');
  });

  it('pads the fraction instead of dropping leading zeros', () => {
    expect(Money.of(5n, 'USD').toDecimalString()).toBe('0.05');
    expect(Money.of(5n, 'KWD').toDecimalString()).toBe('0.005');
    expect(Money.of(0n, 'USD').toDecimalString()).toBe('0.00');
  });

  it('keeps the sign on the outside', () => {
    expect(Money.of(-5n, 'USD').toDecimalString()).toBe('-0.05');
    expect(Money.of(-1234n, 'USD').toDecimalString()).toBe('-12.34');
    expect(Money.of(-1234n, 'JPY').toDecimalString()).toBe('-1234');
  });

  it('does not lose digits past what a double can hold', () => {
    // 2^53 + 1 cents. Any implementation that divides through Number renders this
    // wrong, and renders it wrong in a statement nobody re-checks by hand.
    expect(Money.of(9007199254740993n, 'USD').toDecimalString()).toBe('90071992547409.93');
  });
});

describe('format', () => {
  it('is code, space, amount — for logs, not for humans', () => {
    expect(Money.of(1234n, 'USD').format()).toBe('USD 12.34');
    expect(Money.of(-1234n, 'ARS').format()).toBe('ARS -12.34');
  });

  it('is what string interpolation gives you, so a log line cannot leak a raw bigint', () => {
    expect(`${Money.of(1234n, 'USD')}`).toBe('USD 12.34');
  });
});
