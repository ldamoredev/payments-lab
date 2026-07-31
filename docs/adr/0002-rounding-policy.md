# 0002 — Round at the fraction, half to even, and never inside allocate
Date: 2026-07-31
Status: accepted

## Context

`Money` is an exact integer (ADR 0001), so the only way a fraction can appear is a
division: a percentage fee, a tax, an FX conversion, a split. Two questions have to be
answered once, in writing, or they get answered differently in every call site:

1. **When** does rounding happen — at each step, or once at the end of a chain?
2. **Which way** does a tie go?

The trap named in the contract is the first one. Applying a 2.9% fee and then a 1.5%
platform cut with a rounding at each step is not the same number as applying the
composed factor once, and the difference is real money once you multiply it by the
number of transactions in a month.

## Decision

**A `Money` is always a whole number of minor units.** There is no "unrounded money"
type, so the question "round at each step or at the end" is answered structurally:
rounding happens at the exact moment a fraction is created, which is inside
`Money#multiply` when the factor is a `Rate`, and nowhere else.

**The escape hatch is composing the factors, not deferring the rounding.** A `Rate` is
an exact rational (`295/10000`, never the float `0.0295`), and `Rate#times` multiplies
rates without rounding. A chain of fees is therefore expressed as one composed rate
applied once, which gives "round at the end" semantics while keeping every intermediate
value a legal amount of money. The difference is not theoretical: on USD 11.30 a 2.95%
fee followed by a 1.5% cut rounds to 0 stepwise and to 1 composed, because the discarded
0.335 was what pushed the real result over the halfway mark. There is a test on that
exact amount.

**Ties go to the even neighbour (`RoundingMode.halfEven`) by default.** `halfUp` and
`towardZero` are available per call. The mode is an explicit argument and a polymorphic
strategy object — never a global setting, and never a `switch` that call sites reach into.

**`Money#allocate` does not round at all.** It truncates every share toward zero and then
distributes the leftover minor units one at a time, so the parts sum to exactly the
original amount, always. That property is tested with `fast-check` and is the reason
this operation is not built out of `multiply`.

## Alternatives considered

**A `Decimal`/rational money type that rounds only when persisted.** This is what most
accounting libraries do, and it genuinely answers "round once at the end". Rejected
because it introduces a value that is money-like but cannot be written to the ledger,
and every function then has to declare which of the two it takes. In a double-entry
system where the invariant is "postings sum to zero", an amount that is not yet a whole
minor unit cannot be a posting, so allowing it in the domain buys nothing and costs a
whole second type.

**`halfUp` as the default** ("round half away from zero"). It is what a human expects
and what fee agreements are usually written in. Rejected as the *default* because it is
biased: every tie moves away from zero, so across millions of fee calculations the error
accumulates in one direction instead of cancelling. It stays available for the cases
where a contract specifies it, which is a real requirement, not a hypothetical one.

**A global/ambient rounding mode** (config, or a module-level setting). Rejected: it
makes the result of an arithmetic operation depend on state that is not in the
expression, which is unreviewable and untestable in parallel.

## Consequences

- Applying two rates in sequence rounds twice, and nothing in the type system prevents
  it. Only the convention "compose first, apply once" protects it. This is the sharpest
  edge left in the package, and it is deliberate: the alternative was the second money
  type rejected above.
- The rounding mode used is *not* recorded anywhere. Two runs with different modes
  produce different postings and the ledger cannot tell them apart. If a fee dispute
  ever needs reconstructing (S13), the mode has to be part of the persisted fee rule,
  not an argument at the call site.
- `allocate` is deterministic but biased: the first recipients get the leftover unit
  every time. Deterministic is required (a retry must produce identical postings);
  fair across repeated splits is not, and would need persisted state, which a value
  object must not have.
- Only three rounding modes exist. `ceil`/`floor` for negative amounts are not
  expressible; if a slice needs one, it is a new `RoundingMode` subclass with a test,
  not a mode added to an enum "just in case". Because the modes are classes and not a
  `switch`, adding one touches no existing code — which is the only reason the list is
  allowed to be this short.
