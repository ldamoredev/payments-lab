import { exponentOf, scaleOf } from './currency';
import type { Money } from './money';

/**
 * The decimal representation in major units: `'12.34'`, `'-0.05'`, `'1234'` (JPY),
 * `'1.234'` (KWD).
 *
 * Built by slicing digits, not by dividing. `Number(amount) / 100` would be a float
 * on the display path, which is how a balance ends up rendered as 12.339999999999998
 * in a statement that is otherwise perfectly correct.
 */
export function toDecimalString(value: Money): string {
  const exponent = exponentOf(value.currency);
  const negative = value.amount < 0n;
  const magnitude = negative ? -value.amount : value.amount;

  if (exponent === 0) {
    return `${negative ? '-' : ''}${magnitude}`;
  }

  const scale = scaleOf(value.currency);
  const whole = magnitude / scale;
  const fraction = (magnitude % scale).toString().padStart(exponent, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/**
 * `'USD 12.34'`. Code, space, amount.
 *
 * No `Intl`, no symbols, no locale, no thousands separators — deliberately. This is
 * a debugging and logging representation, not a UI one. Locale-aware presentation
 * belongs at the edge that knows who is reading it, and `Intl.NumberFormat` cannot
 * take a bigint of minor units without a division that reintroduces a float.
 */
export function format(value: Money): string {
  return `${value.currency} ${toDecimalString(value)}`;
}
