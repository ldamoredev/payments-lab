# 0001 — Money as a bigint of minor units
Date: 2026-07-31
Status: accepted

## Context

Every amount in this system has to survive four crossings without changing value:
an HTTP body, TypeScript memory, a Postgres column, and a Kafka message. The
representation has to be exact in all four, and it has to be the *same* representation,
because every conversion is a chance to lose or invent a cent.

The constraint that decides it: `USD 0.10 + USD 0.20` must be `USD 0.30`, and in IEEE
754 doubles `0.1 + 0.2` is `0.30000000000000004`. This is not an edge case at scale —
it is the first addition anyone performs.

## Decision

`Money` is a class holding `amount: bigint` and `currency: Currency`, where `amount`
counts **minor units** (cents, fils, yen) and the currency's ISO 4217 exponent says how
many decimal digits that implies. Instances are frozen and the constructor is private,
so every amount in the system came through a factory that validated it. The currency
code is a *type parameter*, so `usd.add(ars)` is a compile error and not just a runtime
one. (Class rather than module of functions: ADR 0003.)

`bigint` rather than `number` for the amount:

- The ledger column is `BIGINT`, and `node-postgres` returns `BIGINT` as a **string**
  precisely because `Number` cannot hold it. Choosing `bigint` means the boundary is a
  parse, not a lossy cast.
- `Number.MAX_SAFE_INTEGER` is about 9·10¹⁵ minor units — roughly USD 90 trillion.
  A single payment never reaches it; a **trial balance summing every posting in the
  ledger** does, and that sum is the one number the whole S2 slice exists to verify.
  A representation that is only correct for individual rows is not correct.
- `bigint` arithmetic is exact by construction, so there is no operation in the package
  that can silently lose precision. Rounding happens in exactly one place
  (`RoundingMode#divide`), which is what makes ADR 0002 possible at all.

## Alternatives considered

**`number` of minor units.** Faster, JSON-serialisable for free, and correct for any
realistic single amount. Rejected because aggregates are what break, and because the
failure mode is silent: no exception, just a total that is off by a few cents in a
report nobody recomputes by hand. Also, `number` accepts `12.5` — a fractional minor
unit that is really an unmade rounding decision — and there is no cheap way to keep
that out at the type level.

**`NUMERIC(19,4)` in Postgres, decimal strings in the application.** Exact, arbitrary
precision, and the arithmetic can be pushed into the database. Rejected for three
reasons: it is materially slower than integer arithmetic on the hot path, it needs a
decimal library in the application (a dependency the contract does not allow), and it
leaves the scale question open — `NUMERIC(19,4)` for JPY means storing four decimal
digits that cannot exist. Integer minor units make the impossible states unrepresentable
instead of merely unused. It is also what Stripe, Adyen and every payment API this lab
would ever talk to already use, so it removes a conversion at the edge.

**A decimal string as the in-memory representation.** Exact and JSON-friendly, but every
operation would parse and re-serialise, and `'10.0'`, `'10.00'` and `'10'` are three
spellings of one value — so equality stops being structural and starts needing a
normaliser everyone must remember to call.

## Consequences

- **`JSON.stringify` throws on a raw `bigint`.** `Money` carries a `toJSON()` that
  serialises to `{ amount: '1234', currency: 'USD' }` — minor units as a *string*, never
  a decimal number — so a `Money` inside a response body is safe. What is still unsafe
  is reaching past the object: `JSON.stringify({ total: money.amount })` throws, and
  nothing prevents it. The rule is that the wire format is exactly as exact as the
  in-memory one, and the boundary stays visible instead of letting a float escape.
- `bigint` cannot express a fraction, so any proportional operation must state its
  rounding policy. That is ADR 0002, and it exists *because* of this decision.
- Nothing guards against an amount larger than Postgres's `BIGINT` range (±9.22·10¹⁸).
  In memory it is fine; the `INSERT` in S2 is where it fails. The check belongs on the
  column, not in the value object — but it is not written yet, and it is in the debt
  list in `STATUS.md`.
- The currency registry is a hardcoded table. A new currency is a code change, which for
  a lab is a feature: nobody can add a currency without stating its exponent.
