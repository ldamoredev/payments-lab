# payments-lab

Test bench for a distributed payment system. Not a product, not a portfolio piece,
not a Stripe clone. Every slice exists so it can be defended in a system design
interview.

Read [`PROMPT-MAESTRO.md`](./PROMPT-MAESTRO.md) for the contract and
[`STATUS.md`](./STATUS.md) for where things actually stand.

## Requirements

- Node 22.12+ (`.nvmrc`)
- pnpm 10.6+
- Docker (integration tests use Testcontainers against real PostgreSQL — they are
  never mocked and never skipped)

## Getting started

```bash
pnpm install
cp .env.example .env
pnpm compose:up          # Postgres 17, Redis 8, Redpanda, Jaeger
pnpm migrate             # apply db/migrations against DATABASE_URL
pnpm start:api           # http://localhost:3000/health
```

## Commands

| Command | What it does |
|---|---|
| `pnpm typecheck` | `tsc --noEmit` over the whole monorepo |
| `pnpm test` | every test, unit and integration |
| `pnpm test:integration` | Testcontainers suites only (needs Docker) |
| `pnpm test:coverage` | coverage report |
| `pnpm migrate` | apply pending migrations to `DATABASE_URL` |
| `pnpm compose:up` / `:down` / `:nuke` / `:logs` | local stack (`:nuke` deletes volumes) |

## Local endpoints

| Service | Address |
|---|---|
| payments-api | http://localhost:3000 |
| PostgreSQL | `postgres://payments:payments@localhost:5432/payments` |
| Redis | `redis://localhost:6379` |
| Redpanda (Kafka API) | `localhost:19092` |
| Redpanda schema registry | http://localhost:18081 |
| Jaeger UI | http://localhost:16686 |

## Layout

```
apps/payments-api/      HTTP ingress. Health check today, idempotency from S3.
apps/ledger/            S2. Double-entry, append-only postings.
apps/outbox-relay/      S4. Drains outbox with SKIP LOCKED.
apps/settlement-worker/ S5/S6. Inbox dedup, retries, DLQ, saga.
apps/psp-simulator/     S6. Fake PSP: latency, failures, timeouts, duplicate callbacks.
packages/money/         S1. Money value object. Integer minor units.
packages/contracts/     S4. Versioned event schemas.
packages/testing/       Testcontainers helpers, fault injection.
db/                     Plain-SQL migration runner and migrations. No ORM.
deploy/{compose,k8s,gcp}/
docs/{adr,slices,diagramas}/
scripts/
```

Directories with only a README are not workspace packages yet — they are created in
the slice named in that README.

## Rules that are not negotiable

- Amounts are integers in the minor unit (`BIGINT`). Never float, never `NUMERIC` for
  hot arithmetic. Currency lives in a separate `CHAR(3)` column and in the type.
- No ORM anywhere near the money path. `pg` driver and hand-written SQL.
- Redis is never the source of truth for anything monetary.
- Integration tests use real infrastructure. A test that mocks Postgres is not testing
  the thing that breaks.
