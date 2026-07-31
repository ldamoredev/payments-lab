import { describe, expect, it } from 'vitest';

import { Currency, UnknownCurrencyError } from '../src';

describe('Currency', () => {
  it('interns its instances, so there is only ever one USD', () => {
    // Identity comparison is therefore safe, and two parts of the system cannot
    // end up holding USDs that disagree about the exponent.
    expect(Currency.of('USD')).toBe(Currency.of('USD'));
    expect(Currency.of('USD').equals(Currency.of('USD'))).toBe(true);
    expect(Currency.of('USD').equals(Currency.of('ARS'))).toBe(false);
  });

  it('knows its own scale', () => {
    expect(Currency.of('USD').scale).toBe(100n);
    expect(Currency.of('JPY').scale).toBe(1n);
    expect(Currency.of('KWD').scale).toBe(1000n);
  });

  it('parses an unvalidated value at the boundary', () => {
    expect(Currency.parse('USD').code).toBe('USD');
    expect(() => Currency.parse('usd')).toThrow(UnknownCurrencyError);
    expect(() => Currency.parse('BTC')).toThrow(UnknownCurrencyError);
    expect(() => Currency.parse(undefined)).toThrow(UnknownCurrencyError);
    expect(() => Currency.parse({ code: 'USD' })).toThrow(UnknownCurrencyError);
  });

  it('is frozen and cannot be constructed from outside', () => {
    const usd = Currency.of('USD') as { exponent: number };
    expect(() => {
      usd.exponent = 4;
    }).toThrow();
  });

  it('lists everything it supports', () => {
    const codes = Currency.all().map((currency) => currency.code);

    expect(codes).toContain('USD');
    expect(codes).toContain('JPY');
    expect(codes).toContain('KWD');
    expect(new Set(codes).size).toBe(codes.length);
  });
});
