# STATUS — payments-lab
Actualizado: 2026-07-28

## Slice actual
S0 — andamio | sesión 1 de 2 | estado: review — falta que me lo expliquen archivo por
archivo y contestar las tres preguntas de verificación

## Slices cerrados
- [ ] S0 — andamio
- [ ] S1 — money
- [ ] S2 — ledger de doble entrada
- [ ] S3 — idempotency keys
- [ ] S4 — transactional outbox
- [ ] S5 — consumidor idempotente, retries y DLQ

## Decisiones abiertas
- **TypeScript 5.9.3 vs 7.0.2.** Pinneé 5.9.3. TS 7 (compilador nativo en Go) es `latest`
  desde 2026, pero NestJS 11.1.x depende de `emitDecoratorMetadata` para DI y no quiero
  descubrir un gap del compilador nuevo mientras aprendo pagos. Mismo criterio que la
  sección 3 usa para no migrar a NestJS v12: ruido de toolchain que no enseña nada.
  Revisar cuando cierre Tier 1. **Necesita ADR si se confirma.**
- **PostgreSQL 17.10 vs 18.** El doc pide "17+". Me quedé en 17 por ser lo escrito.
  PG18 ya está estable (18.4) y trae async I/O y `uuidv7()`. No bloquea nada de Tier 1.
- **Desviación de la sección 7:** S0 está asignado a Codex en el protocolo multiagente
  y lo hizo Claude Code. Decisión consciente: no había `STATUS.md` todavía, así que no
  había handoff posible. De S11/S12 en adelante vuelve a Codex.
- **Sin `unplugin-swc`.** La receta estándar de NestJS + Vitest agrega SWC porque
  esbuild nunca emitió `design:paramtypes`. Vite 8 transpila con Oxc, que sí lee
  `emitDecoratorMetadata` del tsconfig. Medido, no asumido: apagando esa flag,
  `di-metadata.spec.ts` se pone en rojo. Dos dependencias menos.

## Deuda consciente
- `apps/ledger`, `apps/outbox-relay`, `apps/settlement-worker`, `apps/psp-simulator` y
  `packages/contracts` existen como directorios con un README que dice en qué slice se
  crean, pero **no son workspaces todavía**. Crear cinco packages vacíos que no compilan
  nada es peso muerto en el install.
- `packages/money` es un package real pero no exporta nada. Se llena en S1.
- `0001_baseline.sql` no crea ni una tabla de dominio, a propósito: solo fija el
  timezone de la base en UTC. `schema_migrations` la bootstrapea el runner, porque
  0001 no puede registrarse a sí misma en una tabla que todavía no existe.
- El runner de migraciones no tiene `down`. Rollback = escribir una migración nueva.
  Es deliberado (append-only, mismo criterio que el ledger), pero no está en un ADR.
- Los packages internos exportan `.ts` crudo (`main: src/index.ts`) en vez de `dist/`.
  Simplifica todo hoy (tsx, vitest y tsc lo resuelven solo) pero **no sirve para armar
  una imagen de producción**. Se paga en S11, que es donde importa.
- Sin CI todavía. El trial balance de S2 tiene que correr en CI; ahí se agrega.
- `/health` no chequea ninguna dependencia. Es liveness puro. El split live/ready es S11
  y `health.spec.ts` tiene un test que asserta el 404 de `/health/ready` justo para que
  ese split sea deliberado y no accidental.
- `pnpm migrate` imprime ".env not found" dos veces si no existe `.env` (tsx reenvía el
  flag al proceso hijo). Ruido cosmético, no lo toqué.

## Preguntas que todavía no sé contestar
- ¿Por qué el transporte Kafka de `@nestjs/microservices` corre sobre `kafkajs` y qué
  rompe exactamente si lo uso en el camino del ledger?
- ¿Qué hace `SELECT ... FOR UPDATE SKIP LOCKED` a nivel de locks de Postgres, y por qué
  no se pisan dos relays? ¿Qué pasa con el orden dentro de una partición?
- ¿Cuál es la diferencia real entre `REPLICA IDENTITY DEFAULT` y `FULL` en el WAL?
- Si el proceso muere entre `ledger_written` y `psp_called`, ¿cómo sabe el retry en qué
  punto está sin llamar al PSP para preguntarle?
- ¿Por qué las réplicas no escalan escrituras si el WAL se aplica en paralelo en el
  standby? ¿Qué parte es serializada exactamente?
- ¿Qué garantiza el idempotent producer de Kafka y qué NO garantiza cuando hay un PSP
  externo del otro lado?

## Próxima sesión
Cerrar S0: correr `pnpm compose:up` con Docker prendido, verificar el test de
Testcontainers en verde, y que me expliquen el andamio archivo por archivo.
