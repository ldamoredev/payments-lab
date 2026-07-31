# STATUS — payments-lab
Actualizado: 2026-07-31

## Slice actual
S1 — money | sesión 1 de 2 | estado: artefacto — código y tests cerrados, falta la
prueba del pizarrón

## Slices cerrados
- [x] S0 — andamio (1 sesión) — artefacto: no aplica, es infra
- [x] S1 — money (1 sesión) — artefacto: sí, `docs/slices/S1-money.md` + ADR 0001, 0002 y 0003
- [ ] S2 — ledger de doble entrada
- [ ] S3 — idempotency keys
- [ ] S4 — transactional outbox
- [ ] S5 — consumidor idempotente, retries y DLQ

## Cambio de contrato — 31/07/2026
El contrato pedagógico (sección 1 del `PROMPT-MAESTRO.md`) decía que yo escribía toda la
lógica de dominio y el agente solo andamio y tests en rojo. **Se cambió: ahora el agente
escribe todo el código.** Motivo: con la entrevista al 15/8 y S0 recién cerrando, ese
ritmo no llegaba ni a la mitad del Tier 1. Lo que reemplaza a la regla es el criterio de
cierre: **prueba del pizarrón** (dibujar y explicar el slice en 90 segundos sin mirar el
código) + explicación con dos alternativas antes del código + ADR + artefacto de
entrevista. Actualizado en `PROMPT-MAESTRO.md` §1, `CLAUDE.md` y `AGENTS.md`.

## Decisiones cerradas en esta sesión
- **El dominio se escribe orientado a objetos, no funcional.** La primera versión de
  `packages/money` salió como módulo de funciones sueltas, siguiendo `dinero.js` v2 (la
  referencia que nombra el contrato para S1). Se reescribió a clases: `Money`, `Currency`,
  `Rate`, `RoundingMode`. Motivo: el resto del repo es tres capas con value objects, y el
  tipo del que dependen todos los slices siguientes no puede estar en otro paradigma.
  Bonus no esperado: con métodos, `usd.add(ars)` no compila **sin** el truco de
  `NoInfer<>` que hacía falta con funciones. **Vale para todos los slices que vienen.**
  ADR 0003.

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
- **S0 nunca se verificó contra Docker prendido.** `pnpm compose:up` y el test de
  Testcontainers (`database.integration.spec.ts`) no corrieron todavía: el daemon estaba
  apagado. La suite unitaria sí está en verde. Es lo primero de la próxima sesión.

## Deuda consciente
- `apps/ledger`, `apps/outbox-relay`, `apps/settlement-worker`, `apps/psp-simulator` y
  `packages/contracts` existen como directorios con un README que dice en qué slice se
  crean, pero **no son workspaces todavía**. Crear cinco packages vacíos que no compilan
  nada es peso muerto en el install.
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

### De S1
- **`Money` serializa bien, pero `money.amount` no.** La clase tiene `toJSON()`, así que
  un `Money` adentro de un body sale como `{"amount":"1234","currency":"USD"}`. Lo que
  sigue roto es agarrar el campo por afuera: `JSON.stringify({ total: money.amount })`
  tira `TypeError` y nada lo impide. Costo consciente del ADR 0001.
- **Nada valida que el monto entre en un `BIGINT` de Postgres** (±9,22·10¹⁸). En memoria
  un `bigint` no desborda; el `INSERT` de S2 sí. El chequeo va en la columna, no en el
  value object, pero todavía no está escrito.
- **El modo de redondeo no queda registrado en ningún lado.** Dos corridas con modos
  distintos producen postings distintos y el ledger no los distingue. Si S13 tiene que
  reconstruir una disputa de fees, el modo tiene que ser parte de la regla persistida.
- **Aplicar dos `Rate` seguidos redondea dos veces** y el tipo no lo impide. `Rate#times`
  es la salida, pero es una convención, no una garantía. Hay un test con el caso concreto
  (USD 11.30, 2.95% y después 1.5%: da 0 paso a paso y 1 componiendo). ADR 0002.
- **`allocate` reparte el resto siempre a los primeros.** Determinístico (necesario para
  que un retry produzca los mismos postings), injusto entre repartos repetidos. Rotar
  requeriría estado persistido y un value object no lo puede tener.
- `equals` devuelve `false` entre monedas distintas en vez de tirar, a diferencia de
  `add`/`compare` que tiran `CurrencyMismatchError`. Es intencional (preguntar si dos
  cosas son iguales siempre tiene respuesta) pero es una asimetría de API.
- El registro de monedas es una tabla hardcodeada de 11 códigos. Agregar una moneda es
  un cambio de código, lo cual para el lab es una feature: nadie la agrega sin declarar
  el exponente.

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
- **Nueva (S1):** si el PSP me devuelve el monto como decimal en JSON (`"12.34"`), ¿en
  qué punto exacto lo convierto, y qué hago si el exponente que él asume no coincide con
  el que tengo en la tabla? La conciliación de S13 vive o muere en esa respuesta.
- **Nueva (S1):** ¿cómo se modela una conversión FX en el ledger sin que la transacción
  deje de sumar cero, si las dos patas están en monedas distintas? La invariante de suma
  cero es *por moneda*, así que hace falta una cuenta de posición de cambio. Eso es S2.

## Próxima sesión
Levantar Docker, correr `pnpm compose:up` y el test de Testcontainers para cerrar la
verificación pendiente de S0, y arrancar S2 (ledger de doble entrada).
