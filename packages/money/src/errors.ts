/**
 * Domain errors, not HTTP errors. This package knows nothing about status codes:
 * the mapping to 4xx/5xx is an exception filter's job in payments-api (S3).
 *
 * Every one of these is a programming error or a bad input at a boundary, never
 * an expected control-flow branch, so they are thrown and not returned.
 */
export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class UnknownCurrencyError extends MoneyError {
  constructor(readonly received: unknown) {
    super(`Unknown currency: ${JSON.stringify(received)}`);
  }
}

/**
 * Thrown when two amounts in different currencies meet.
 *
 * The type system already blocks this at compile time (see `NoInfer` in money.ts).
 * This exists for the values that were never type-checked to begin with: a row
 * read out of Postgres, a message off the broker, a JSON body.
 */
export class CurrencyMismatchError extends MoneyError {
  constructor(
    readonly left: string,
    readonly right: string,
  ) {
    super(`Currency mismatch: ${left} and ${right} cannot be combined`);
  }
}

export class InvalidAmountError extends MoneyError {}

export class AllocationError extends MoneyError {}
