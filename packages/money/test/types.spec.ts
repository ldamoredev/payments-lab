import { describe, expectTypeOf, it } from 'vitest';

import { Money } from '../src';

/**
 * The point of putting the currency in the type is that most mismatches never
 * reach a test run at all. These assertions fail at `pnpm typecheck`, which is
 * where they are supposed to fail.
 *
 * With methods this comes for free: `add(other: Money<C>)` has `C` already fixed
 * by the receiver, so there is no inference left to widen. The functional shape
 * needed a `NoInfer` on the second parameter to get the same guarantee.
 *
 * Nothing in the first block is ever called: the expressions exist so the compiler
 * has to judge them, and running them would only prove the runtime backstop, which
 * money.spec.ts already covers.
 */
describe('currency lives in the type', () => {
  const usd = Money.of(100n, 'USD');
  const ars = Money.of(100n, 'ARS');

  it('rejects mixed-currency operands at compile time', () => {
    expectTypeOf(() => {
      // @ts-expect-error USD and ARS are different types, not different values.
      usd.add(ars);
      // @ts-expect-error same for every binary operation.
      usd.subtract(ars);
      // @ts-expect-error and for the comparator.
      usd.compareTo(ars);
      // @ts-expect-error 'XBT' is not in the registry, so it is not a CurrencyCode.
      Money.of(1n, 'XBT');
    }).toBeFunction();
  });

  it('does not widen the currency when both operands agree', () => {
    expectTypeOf(usd.add(Money.of(1n, 'USD'))).toEqualTypeOf<Money<'USD'>>();
    expectTypeOf(usd.split(2)).toEqualTypeOf<Money<'USD'>[]>();
    expectTypeOf(usd.code).toEqualTypeOf<'USD'>();
  });

  it('is honest that a value parsed at a boundary has no known currency', () => {
    expectTypeOf(Money.parse('100', 'USD')).toEqualTypeOf<Money>();
  });
});
