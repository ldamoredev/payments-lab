# Architecture Decision Records

One decision per file, numbered: `NNNN-short-title.md`.

An ADR is written when a decision had a real alternative. Not for "I used Postgres".

Structure:

```markdown
# NNNN — Title
Date: YYYY-MM-DD
Status: proposed | accepted | superseded by NNNN

## Context
## Decision
## Alternatives considered
## Consequences
```

An ADR states the decision and, above all, **what it cost**. The "Alternatives
considered" section is the one that gets used in an interview: a decision without a
discarded alternative is not a decision, it is a default.
