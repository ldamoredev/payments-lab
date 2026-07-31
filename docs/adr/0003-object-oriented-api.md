# 0003 — Money is a class with methods, not a module of functions
Date: 2026-07-31
Status: accepted

## Context

The first implementation of `packages/money` was a module of free functions —
`add(a, b)`, `allocate(m, ratios)`, `divideRounded(n, d, mode)` — following
`dinero.js` v2, which is the reference named in the contract for this slice.

That is not how the rest of this codebase is built, and more importantly it is not how
the code that has to be *defended in an interview* is built: the whole repo is a
three-layer architecture with a domain layer of value objects and entities, and the
domain type that every other slice depends on cannot be the one that is written in a
different paradigm from everything around it.

## Decision

Every concept in the package is a class with behaviour, and the data is private to it:

- **`Money`** — private constructor, static factories (`of`, `fromDecimal`, `parse`,
  `zero`, `sum`), instance methods (`add`, `subtract`, `multiply`, `allocate`, `split`,
  `compareTo`, `equals`, `toDecimalString`, `format`, `toJSON`). Frozen; every operation
  returns a new instance.
- **`Currency`** — knows its own exponent and scale. Instances are interned, so
  `Currency.of('USD') === Currency.of('USD')` and there cannot be two USDs in the system
  that disagree about the exponent.
- **`Rate`** — an exact rational; composition is `first.times(second)`.
- **`RoundingMode`** — an abstract class with a template method: the shared integer
  arithmetic lives in `divide`, and each concrete mode (`halfEven`, `halfUp`,
  `towardZero`) answers only the one question that differs. Stateless singletons.

## Alternatives considered

**Free functions in a module** (the `dinero.js` v2 shape). Real advantages: it is
tree-shakeable, it composes with `pipe`, and it makes it impossible to accidentally hold
state. Rejected because the tree-shaking argument is worth nothing here — this is a
server-side package, there is no bundle to shrink — and because it forces the domain
into a paradigm the rest of the repo does not use, for a benefit that only applies to
browser code.

There was also a concrete type-level cost. With functions, `add(a, b)` infers the
currency parameter from *both* arguments and happily widens to `'USD' | 'ARS'`, so the
mismatch compiles and only fails at runtime. Fixing it required a `NoInfer<>` on every
second parameter — a trick that has to be explained to every reader. With methods, the
receiver fixes the type parameter and there is nothing left to infer: `usd.add(ars)`
simply does not compile. The object-oriented shape is the one that needs *less*
cleverness to be safe.

**A class with public fields and external helper functions** (an anemic `Money` plus a
`MoneyOperations` module). Rejected on sight: it is the anemic domain model, the data
ends up validated in some paths and not others, and the invariant "an amount is always a
whole number of minor units in a known currency" stops being enforced by construction.

**Rounding as a string union plus a `switch`** (the first implementation). Simpler to
read at a glance, and one fewer concept. Rejected because every new mode edits a
`switch` that call sites depend on, whereas a subclass adds behaviour without touching
existing code — and because the strategy object is a better answer to the interview
question "how would you add a rounding mode your fee provider requires?".

## Consequences

- The package is not tree-shakeable. Irrelevant server-side, and stated here so nobody
  reopens it on style grounds.
- `Money.parse` at a boundary returns `Money<CurrencyCode>` — the honest type, since a
  database row does not carry a compile-time currency. Narrowing it is the caller's job.
- Static factories replace constructors. `new Money(...)` is impossible from outside,
  which means every instance was validated, but it also means the class cannot be
  subclassed usefully. That is intended: a value object with subclasses is a value
  object with two definitions of equality.
- Every operation allocates a new frozen object. At ledger volumes this has never been
  measured to matter, and the anti-objective about optimising without a number applies.
