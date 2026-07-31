import { describe, expectTypeOf, it } from 'vitest';

import { add, compare, fromMinorUnits, subtract, type Money } from '../src';

/**
 * The point of putting the currency in the type is that most mismatches never
 * reach a test run at all. These assertions fail at `pnpm typecheck`, which is
 * where they are supposed to fail.
 *
 * Nothing in here is ever called: the expressions exist so the compiler has to
 * judge them, and calling them would only prove the runtime backstop, which
 * money.spec.ts already covers.
 */
describe('currency lives in the type', () => {
  const usd = fromMinorUnits(100n, 'USD');
  const ars = fromMinorUnits(100n, 'ARS');

  it('rejects mixed-currency operands at compile time', () => {
    expectTypeOf(() => {
      // @ts-expect-error USD and ARS are different types, not different values.
      add(usd, ars);
      // @ts-expect-error same for every binary operation.
      subtract(usd, ars);
      // @ts-expect-error and for the comparator.
      compare(usd, ars);
      // @ts-expect-error 'XBT' is not in the registry, so it is not a CurrencyCode.
      fromMinorUnits(1n, 'XBT');
    }).toBeFunction();
  });

  it('does not widen the currency when both operands agree', () => {
    expectTypeOf(add(usd, fromMinorUnits(1n, 'USD'))).toEqualTypeOf<Money<'USD'>>();
  });
});
