# PROMPT MAESTRO — `payments-lab`

**Bootcamp de sistema de pagos distribuido. Objetivo: cerrar huecos técnicos concretos y generar munición verbal para entrevistas de system design.**

Versión 1.0 — 28/07/2026
Autor: Lautaro Damore (@ldamoredev)

---

## 0. Cómo se usa este documento

Este archivo vive en la raíz del repo como `PROMPT-MAESTRO.md` y es el contrato entre vos y cualquier agente (Claude Code, Codex) que toque el proyecto.

**Al arrancar cualquier sesión de agente, pegá esto:**

> Leé `PROMPT-MAESTRO.md` y `STATUS.md` completos antes de escribir una línea. Respetá el contrato pedagógico de la sección 1 sin excepciones. Decime en qué slice estamos según STATUS.md y esperá mi confirmación antes de empezar. No arranques el slice siguiente automáticamente.

---

## 1. Contrato pedagógico — LO MÁS IMPORTANTE DE ESTE DOCUMENTO

> **Revisión 1.1 — 31/07/2026.** La versión 1.0 decía que yo escribía toda la lógica de
> dominio y el agente solo andamio y tests en rojo. Con la entrevista al 15/8 y S0 recién
> cerrando, ese ritmo no llega ni a la mitad del Tier 1. La regla cambia: **el agente
> escribe todo el código, incluida la lógica de dominio.** Lo que no cambia es para qué
> existe el repo — si termino con código que no puedo defender, el proyecto falló igual.

**Lo que reemplaza a la división de trabajo:**

El criterio de cierre de un slice ya no es quién tipeó las líneas. Es **la prueba del
pizarrón**: dibujo y explico el slice en 90 segundos sin mirar el código. Un slice con
tests en verde que no pasa esa prueba está sin cerrar, y la deuda va a `STATUS.md`.

Para que eso sea posible, el agente entrega en cada slice, sin excepción:

1. **La explicación antes del código.** El concepto, el problema que resuelve, y **al
   menos dos alternativas con sus trade-offs**. Si el slice se entrega sin esto, no está
   entregado.
2. **Tests que muestran la invariante.** No cobertura: cada test tiene que dejar claro
   qué se rompe si la invariante se cae.
3. **La implementación**, con comentarios en los puntos donde el código es más astuto de
   lo obvio, explicando por qué.
4. **Review adversarial de su propio código.** El agente hace de entrevistador senior
   hostil y busca el modo de falla que la implementación no consideró. Lo que encuentre
   y no arregle va a la deuda consciente.
5. **El artefacto de entrevista** en `docs/slices/`, con la estructura de la sección 6, y
   un ADR por cada decisión con alternativa real.

**Anti-objetivo que sigue vigente y ahora pesa más:** no escribir código que no pueda
explicar en 90 segundos sin mirar la pantalla. Antes lo garantizaba el hecho de tipearlo
yo. Ahora lo tiene que garantizar la explicación y el artefacto — es la única red que
queda.

---

## 2. Qué es y qué NO es este proyecto

**Es:** un banco de pruebas. Un monorepo donde cada slice existe para poder decir en una entrevista *"eso lo implementé, y me rompió acá"*.

**No es:**
- Un producto ni una pieza de portfolio público. No lleva landing, ni identidad de marca, ni deploy permanente.
- Un clon de Stripe. No hay onboarding, ni KYC, ni UI, ni multi-tenancy real, ni frontend. **Cero UI.** Todo se ejerce por HTTP y por scripts.
- Una excusa para no hacer outreach. Si el bloque 19-21 se lo come esto entero durante semanas, el objetivo de agosto se cae.

**Anti-objetivos explícitos:**
- No optimizar performance sin un número medido antes.
- No agregar una tecnología porque queda linda en el README.
- No refactorizar un slice cerrado salvo que un slice nuevo lo exija.
- **No escribir código que no pueda explicar en 90 segundos sin mirar la pantalla.**

---

## 3. Stack — decisiones tomadas y por qué (estado del arte a julio 2026)

Estas decisiones ya están tomadas. No se reabren sin un ADR.

### Estilo de código: orientado a objetos, sin excepciones
**Agregado el 31/07/2026, después de reescribir `packages/money` entero. Vale para todos los agentes y para todos los slices que vienen. Autoridad: ADR 0003.**

Todo el dominio se escribe orientado a objetos. No es preferencia de estilo: la arquitectura de este repo es de tres capas con value objects y entidades, y un package escrito en otro paradigma vuelve inconsistente al tipo del que dependen todos los slices siguientes. En concreto: clases con comportamiento y nada de modelo anémico (`money.add(other)`, nunca `add(money, other)`); estado privado o `readonly`, value objects congelados, cada operación devuelve una instancia nueva; constructores privados con factories estáticas, para que toda instancia que existe haya pasado por una validación; polimorfismo en vez de `switch` sobre un tag, así una variante nueva es una subclase y no una rama más; un método `parse` explícito por clase como frontera para los datos sin tipar (fila de Postgres, body JSON, header de mensaje); y excepciones como clases de dominio con una raíz por package, nunca `throw new Error('...')` pelado.

Hay un beneficio concreto además de la consistencia, y es material para la entrevista: con métodos, el receptor fija el parámetro de tipo de la moneda, así que `usd.add(ars)` no compila. La versión con funciones sueltas infiere de los dos argumentos, ensancha a `'USD' | 'ARS'` y necesita un `NoInfer<>` en cada segundo parámetro para lograr lo mismo. **La forma OO necesita menos trucos para ser segura.**

**Único lugar donde no aplica:** infra y tooling puro — configs, scripts de migración, manifests de K8s, `docker-compose`. Ahí manda lo idiomático de la herramienta.

### Runtime y framework
- **Node LTS + TypeScript strict + NestJS 11.1.x.** Pinneado. NestJS v12 está en prerelease bajo el tag `next` (migración completa a ESM, Vitest en lugar de Jest, oxlint en lugar de ESLint, Rspack en lugar de webpack), apuntado a Q3 2026. **No migrar a v12 durante el bootcamp**: es ruido de toolchain que no enseña nada de pagos. Sí saber que existe y por qué — es una pregunta razonable de entrevista.
- **Vitest** para tests, aunque v11 traiga Jest por defecto. Ya lo uso y es hacia donde va el framework.
- **Testcontainers** para integración. Nada de mocks para Postgres ni para el broker: los bugs que importan acá viven en la frontera con la infra real.

### NestJS: cómo mapearlo a lo que ya sé
El hueco declarado es "NestJS no shippeado". El hueco real es chico: DI, módulos y capas es exactamente cómo ya trabajo en 404 Crafters. Lo que hay que internalizar es el vocabulario propio del framework y dónde va cada cosa:
- **Guards** → autenticación/autorización antes del handler
- **Interceptors** → cross-cutting alrededor del handler (tracing, logging, transformación de respuesta)
- **Pipes** → validación y transformación de input
- **Exception filters** → mapeo de errores de dominio a respuestas HTTP
- **Custom providers + `useFactory`** → inyección de puertos del dominio

El framework no cambia mi arquitectura de tres capas. Solo le pone nombres. Ese es el mensaje en la entrevista.

### Mensajería
- **Local: Redpanda** vía Docker Compose y Testcontainers. Kafka-compatible, sin JVM, sin ZooKeeper, arranca en milisegundos. Kafka de verdad en un laptop es una pérdida de tiempo.
- **Cliente: `@confluentinc/kafka-javascript`**, no `kafkajs`.
  **Este es un punto fuerte de conversación en una entrevista.** KafkaJS es el cliente más popular y más idiomático, pero está sin mantenimiento activo (última release relevante, febrero 2023) y buscando maintainers. Confluent sacó su cliente oficial: wrapper sobre `librdkafka`, API compatible con KafkaJS para facilitar la migración, y soporta idempotent producer, transactional producer y EOS.
  **La trampa:** el transporte Kafka de `@nestjs/microservices` corre sobre `kafkajs`. Decisión del proyecto: uso el transporte de Nest para el flujo de eventos no críticos, y el cliente de Confluent **directo** para el camino crítico del ledger. Poder explicar por qué hay dos clientes en el repo vale más que la prolijidad de tener uno.
- **RabbitMQ** aparece en un solo slice, para contrastar semánticas (routing, DLX nativo, ack/nack) contra el modelo de log de Kafka. No es el broker principal.
- **Pub/Sub** aparece solo en el sprint de GCP, para comparar garantías.

### Datos
- **PostgreSQL 17+.** Montos como **enteros en unidad menor** (`BIGINT`), nunca `float`, nunca `NUMERIC` para aritmética caliente. Columna de moneda separada (`CHAR(3)`). Es lo que hace Stripe y lo que evita toda la clase de bugs de punto flotante.
- **Redis** para deduplicación de idempotencia con TTL, rate limiting y locks. **No** como fuente de verdad de nada monetario.
- **Acceso a datos:** driver `pg` + SQL a mano para el ledger. Nada de ORM en el camino del dinero. Un ORM en la ruta crítica esconde exactamente lo que este proyecto quiere enseñar (locking, `SKIP LOCKED`, constraints, planes de ejecución).

### Resiliencia y observabilidad
- **`opossum` 10.x** para circuit breakers.
- **OpenTelemetry** con `@opentelemetry/sdk-node` + `auto-instrumentations-node`, exportando OTLP a un stack local (Jaeger o Grafana Tempo en Compose).
  Trampas conocidas: la inicialización tiene que correr **antes** del bootstrap de Nest; `@opentelemetry/instrumentation-fastify` fue removido de `auto-instrumentations-node` en marzo 2026 (si uso Fastify, va `@fastify/otel`); los spans a nivel ORM necesitan paquetes aparte; la propagación de contexto por mensajería **hay que hacerla a mano** en los headers del mensaje.

### Infra
- **K8s local con k3d o kind.** Todo el aprendizaje de Kubernetes pasa acá.
- **GCP en un solo sprint acotado**, con gate de costo explícito (sección 9). El free tier de GKE da USD 74,40/mes de crédito que cubre el fee de management de **un** cluster zonal o Autopilot ($0.10/hora) — pero **no cubre el compute de los pods**. Eso se paga. No dejar nada prendido.

---

## 4. Arquitectura del repo

```
payments-lab/
├── PROMPT-MAESTRO.md          # este archivo
├── STATUS.md                  # fuente de verdad del estado (sección 8)
├── CLAUDE.md / AGENTS.md      # reglas para agentes, apuntan acá
├── docs/
│   ├── adr/                   # una decisión por archivo, numeradas
│   ├── slices/                # el artefacto de entrevista de cada slice
│   └── diagramas/             # excalidraw/mermaid, hechos a mano
├── apps/
│   ├── payments-api/          # ingreso HTTP, idempotencia, orquestación
│   ├── ledger/                # doble entrada, invariantes
│   ├── outbox-relay/          # publisher del outbox
│   ├── settlement-worker/     # consumidor, saga, compensación
│   └── psp-simulator/         # PSP falso: latencia, errores, timeouts, duplicados
├── packages/
│   ├── money/                 # value object Money
│   ├── contracts/             # schemas de eventos versionados (Zod)
│   └── testing/               # helpers de Testcontainers, fault injection
├── db/migrations/
├── deploy/{compose,k8s,gcp}/
└── scripts/                   # carga, caos, reconciliación, verificación
```

**El `psp-simulator` es la pieza más importante después del ledger.** Es lo que hace que los slices de resiliencia sean reales. Tiene que poder: meter latencia configurable, fallar con un porcentaje, timeoutear sin responder, devolver 500 *después* de haber cobrado, y duplicar callbacks. Sin eso, los circuit breakers y las sagas son decorativos.

---

## 5. Protocolo de fases

- **Un slice por vez.** El agente nunca arranca el siguiente sin que yo lo pida explícitamente.
- **Timebox por slice: 2 sesiones de 2 horas.** Si a la tercera sesión no cerró, se corta: se documenta qué faltó en `STATUS.md` y se sigue. Un slice abierto eternamente mata el bootcamp.
- **Definition of done de un slice** (los cinco, sin excepción):
    1. Tests en verde, incluyendo al menos un test de concurrencia o de falla.
    2. Un ADR si hubo una decisión con alternativa real.
    3. El artefacto de entrevista de 1 página en `docs/slices/`.
    4. `STATUS.md` actualizado.
    5. **La prueba del pizarrón**: puedo dibujar y explicar el slice en 90 segundos sin mirar el código.
- **Commit por unidad chica**, typecheck en verde antes de avanzar, reporte de desviación al cerrar el slice (qué salió distinto de lo planeado).

---

## 6. Los slices

Cada slice se documenta en `docs/slices/SN-nombre.md` con esta estructura fija:

```markdown
# SN — Nombre
## El problema en una frase
## Cómo lo resolví (5 líneas máximo)
## Las alternativas que descarté y por qué
## El modo de falla que me sorprendió
## Cómo lo explico en 90 segundos
## La pregunta que me haría un entrevistador hostil
```

---

### TIER 1 — Núcleo de pagos (esto es lo que entra en la entrevista)

#### S0 — Andamio
**Aprendo:** NestJS 11 en serio, Testcontainers, migraciones, Compose.
**Construyo:** monorepo, `payments-api` con un health check, Postgres, Redpanda, Jaeger, un test de integración que levanta Postgres real.
**No construyo:** nada de dominio.
**Artefacto:** ninguno. Es infra.

#### S1 — Money
**Aprendo:** el dominio de Money de verdad. Por qué el float es un bug esperando, cómo se reparte un monto sin perder ni inventar centavos, cómo el tipo evita sumar USD con ARS.
**Construyo:** `packages/money`. Enteros en unidad menor. Operaciones: `add`, `subtract`, `multiply`, `allocate` (reparto con distribución determinística del resto), `compare`, `format`. Moneda en el tipo. Manejo de monedas sin decimales (JPY) y de tres decimales (KWD).
**Tests:** property-based con `fast-check`. La propiedad que importa: **la suma de las partes de un `allocate` es siempre exactamente el total**, para cualquier monto y cualquier vector de ratios. Esa property sola encuentra bugs que veinte tests de ejemplo no encuentran.
**Referencia:** `dinero.js` v2 (funcional, inmutable, tree-shakeable, currency tipada). Lo leo, no lo uso — la gracia es implementarlo.
**Trampa:** redondear al final vs. redondear en cada paso. Elegir y documentar.
**Artefacto:** *"¿Por qué `BIGINT` de centavos y no `NUMERIC(19,4)`?"* — respuesta: aritmética de enteros exacta y rápida, y es la representación que usan las APIs de pagos, así que evito conversiones en el borde. `NUMERIC` es preciso pero más lento y me deja el problema de la escala.

#### S2 — Ledger de doble entrada
**Aprendo:** el modelo contable como primitiva de software. Balances derivados, no almacenados. Inmutabilidad.
**Construyo:** `accounts`, `transactions`, `postings`. Reglas duras:
- **Los postings son append-only.** Nunca `UPDATE`, nunca `DELETE`. Una corrección es un asiento reverso.
- **Suma cero**: los postings de una transacción suman exactamente cero por moneda. Se valida **dos veces**: en el tipo del dominio y con un constraint/trigger en Postgres. La invariante en la base es el backstop cuando el código tenga un bug.
- **El balance se deriva** sumando postings. Snapshots de balance solo como caché, con verificación contra la suma.
  **Trampa:** la cuenta de contrapartida. Si un usuario deposita, ¿de dónde sale la plata? Modelar cuentas de sistema (`external:acquirer`, `revenue:fees`) desde el principio, o el ledger no cierra nunca.
  **Artefacto:** *"¿Cómo sabés que tu ledger está bien?"* — trial balance: la suma de todos los postings por moneda es cero. Es un script, corre en CI, y falla el build si no da cero.

#### S3 — Idempotency keys
**Aprendo:** la pregunta número uno de una entrevista de pagos.
**Construyo:** header `Idempotency-Key` sobre `POST /payments`, con las **cuatro** piezas (sin las cuatro no es idempotencia, es un caché disfrazado):
1. **Índice único** sobre `(account_id, idempotency_key)`.
2. **Fingerprint del request.** Misma key + body distinto → `422`. Sin esto no distingo un retry legítimo de un bug del cliente.
3. **Lock de in-progress.** Request concurrente con la misma key mientras la primera está en vuelo → `409`.
4. **Recovery points.** La operación es una máquina de estados persistida (`started` → `ledger_written` → `psp_called` → `finished`). Si el proceso muere en el medio, el retry retoma desde el punto correcto y **no re-ejecuta el efecto anterior**.
   Más: respuesta cacheada (incluidos los errores), reaper con retención de 24h.
   **Tests obligatorios:** dos requests concurrentes con la misma key → exactamente uno ejecuta. Proceso matado entre fases → el retry no duplica el cobro.
   **Referencia:** el post canónico de Brandur sobre idempotency keys en Postgres.
   **Artefacto:** *"Mismo key, body distinto: ¿qué devolvés?"* La respuesta correcta no es "lo proceso igual".

#### S4 — Transactional outbox
**Aprendo:** el problema del dual-write. Por qué "guardo en la base y después publico al broker" pierde eventos en silencio.
**Construyo:** tabla `outbox` escrita **en la misma transacción** que el posting del ledger. Relay separado que la drena con `SELECT ... FOR UPDATE SKIP LOCKED` (permite varios relays concurrentes sin pisarse), publica al broker, y marca. Orden preservado por `aggregate_id` usando la key de partición.
**Empiezo con polling, no con CDC.** Polling es más fácil de construir, de debuggear y de operar. El esquema de la tabla es el mismo en los dos casos, así que migrar a CDC después no toca la aplicación.
**Diseño el CDC igual, en un ADR, sin implementarlo:** Debezium leyendo el WAL. Lo que hay que saber para defenderlo: `REPLICA IDENTITY DEFAULT` (no `FULL`) porque la tabla es insert-only; tabla angosta, referencias por ID, no volcar la fila entera; **particionar por tiempo y hacer `DROP PARTITION`** en vez de `DELETE` (el delete genera WAL por fila y bloat de índices); y el riesgo operativo real: el replication slot pinnea WAL, si el conector se cae o se atrasa el WAL crece sin límite y **eso tiró primarios en producción** — se acota con `max_slot_wal_keep_size` y alertas sobre `pg_replication_slots`.
**Artefacto:** *"¿Por qué no publicás al broker desde el mismo método que escribe en la base?"*

#### S5 — Consumidor idempotente, retries y DLQ
**Aprendo:** at-least-once es lo que hay; exactly-once se construye en el sink.
**Construyo:** tabla `inbox` de deduplicación por `message_id`, procesamiento con retry exponencial **con jitter**, DLQ después de N intentos, y un script de replay desde la DLQ. Un slice chico con RabbitMQ para ver el DLX nativo y contrastarlo con el modelo de log de Kafka.
**El punto central del slice, y probablemente la frase más valiosa de todo el bootcamp:** el EOS de Kafka aplica **dentro** de Kafka — consumir de un topic, procesar y producir a otro topic del mismo cluster, atómicamente, vía idempotent producer y transacciones. En cuanto hay un PSP externo del otro lado, exactly-once **no existe**: lo que hay es at-least-once más idempotencia en el receptor. Decir esto bien separa a un senior de alguien que repitió un blog post.
**Trampa:** mensaje veneno que falla siempre y bloquea la partición. Por eso la DLQ no es opcional.
**Artefacto:** *"¿Tu sistema es exactly-once?"* — la respuesta honesta, con la distinción de arriba.

---

### TIER 2 — Distribución y falla

#### S6 — Saga y compensación
**Aprendo:** transacciones distribuidas sin lock global.
**Construyo:** el flujo `authorize → capture → settle` contra el `psp-simulator`, con compensaciones (`void`, `refund`) y máquina de estados persistida. Orquestación, no coreografía — un orquestador explícito es más fácil de defender en un pizarrón.
**Después de implementarla a mano, la comparo** con durable execution (Temporal, Restate, DBOS), sin implementarla. El argumento de 2026: los sagas a mano son mucho boilerplate frágil, y estas plataformas mueven la durabilidad al runtime. **Cuándo NO usarlas:** saga de 2-3 pasos con compensaciones simples, o throughput muy alto donde el overhead por step pesa. Y la advertencia que vale citar: durable execution resuelve durabilidad de ejecución, no corrección de negocio — si la lógica del saga está mal, la ejecuta mal de forma confiable.
**Trampa:** compensar un `capture` no es "borrar el capture". Es un refund, que es otro movimiento contable. El ledger tiene que reflejar los dos.
**Artefacto:** *"El paso 3 falla después de que el 2 ya cobró. Contame qué pasa."*

#### S7 — Circuit breakers, backpressure, deadlines
**Aprendo:** cómo no cascadear.
**Construyo:** `opossum` alrededor del PSP, con bulkhead (límite de concurrencia por dependencia), propagación de deadline, y load shedding por profundidad de cola.
**Las tres reglas que importan:**
- **En un camino de dinero no va fallback genérico.** Se falla cerrado, explícito, con manejo del lado del cliente. Un fallback que "devuelve algo" en un cobro es una forma de mentir.
- Breaker + retries agresivos = amplificación de carga. Si ya reintenta el llamador, acá se reintenta poco.
- El `timeout` del breaker va apenas por encima del p95 real de la dependencia y por debajo del timeout del cliente. Mal calibrado, el breaker se abre solo por desalineación y no por fallas.
  **Artefacto:** *"El PSP se pone lento, no caído. ¿Qué hace tu sistema?"* — la degradación por latencia es más difícil que la caída y es lo que suelen preguntar.

#### S8 — Tracing distribuido
**Aprendo:** ver una operación entera cruzando procesos.
**Construyo:** una traza que va desde el `POST /payments` → ledger → outbox → broker → `settlement-worker` → PSP. La parte que enseña de verdad: **inyectar y extraer el contexto W3C `traceparent` en los headers del mensaje a mano** — la mensajería no lo propaga sola. Spans custom en los puntos de decisión del dominio. Correlación de logs por `trace_id`. Métricas RED.
**Trampa:** inicializar OTel después del bootstrap de Nest y no ver nada. Va antes, siempre.
**Artefacto:** un screenshot de la traza completa. Es lo que más impresiona en una llamada compartiendo pantalla.

---

### TIER 3 — Escala y operación

#### S9 — Read replicas y read-your-writes
**Aprendo:** el lag de replicación como problema de producto, no de infra.
**Construyo:** réplica en Compose, ruteo de lecturas, y la demo del bug: pago exitoso → `GET /payments/:id` contra la réplica → todavía no está. Después el fix: **ruteo por LSN** — guardo el LSN del write y ruteo la lectura a una réplica que ya lo aplicó, o al primario si ninguna llegó. Es el truco de Bitbucket y es un golpe fuerte en una entrevista.
**Para el argumento:** las réplicas escalan lecturas barato; el flush del WAL es serializado por diseño, así que **las réplicas no escalan escrituras**. Por eso sharding y réplicas son problemas distintos.
**Artefacto:** *"Escalá las lecturas."* → *"¿Y qué pasa con la consistencia?"*

#### S10 — Particionado y sharding
**Aprendo:** dónde termina un Postgres.
**Construyo:** particionado declarativo por tiempo de `postings` y `outbox`, con retención por `DROP PARTITION`. Mido con `EXPLAIN` antes y después: partition pruning.
**Diseño sin implementar:** sharding por hash de `account_id`, y los problemas que trae — transacciones cross-shard, resharding, queries globales, y por qué una transferencia entre dos cuentas de shards distintos vuelve al problema del saga.
**Artefacto:** *"¿Cuándo shardearías?"* — la respuesta buena empieza con un número medido, no con una tecnología.

#### S11 — Kubernetes
**Aprendo:** correr esto en K8s local (k3d).
**Construyo:** deployments, services, ConfigMaps/Secrets, HPA, PodDisruptionBudget.
**Lo que importa de verdad para pagos y casi nadie hace bien:**
- **Distinguir liveness de readiness.** Un consumidor sano pero atrasado no se reinicia: se saca de readiness. Confundirlas hace que K8s mate consumidores en el peor momento.
- **Shutdown graceful.** `SIGTERM` → dejar de tomar mensajes nuevos → **terminar los que están en vuelo** → commitear offsets → salir. Con `terminationGracePeriodSeconds` acorde. Sin esto, cada deploy deja pagos a medias.
- Startup probe para el arranque lento sin que liveness lo mate.
  **Artefacto:** *"Deployás en medio del pico. ¿Qué pasa con los pagos en vuelo?"*

#### S12 — GCP (sprint único, con gate de costo)
**Aprendo:** la traducción de todo lo anterior a servicios administrados. Un solo fin de semana.
**Construyo:** Artifact Registry, GKE Autopilot, Cloud SQL con réplica, Pub/Sub como segundo broker.
**El valor está en la comparación**, no en el deploy: Pub/Sub vs Kafka. Ack deadlines vs offsets. DLQ nativa vs implementada. Ordering keys vs particiones. Push vs pull. Eso es lo que se pregunta.
**Gate de costo:** ver sección 9. Innegociable.
**Artefacto:** *"Trabajaste en AWS. ¿Cómo se traduce a GCP?"* — traducir servicios es fácil; lo que hay que mostrar es que sé qué cambia en las garantías.

#### S13 — Conciliación (el cierre)
**Aprendo:** nada nuevo. Este slice existe para **conectar el bootcamp con Inviu**, que es mi munición más fuerte.
**Construyo:** un extracto simulado del PSP y un proceso que lo compara contra el ledger. Snapshots del payload crudo para auditabilidad. Materialización de las diferencias en una tabla consultable. Clasificación de breaks: falta en el ledger, falta en el PSP, monto distinto, timing (pendiente de un lado). Resolución de identidad entre dos espacios de IDs.
**Por qué este slice cierra el arco:** el aviso de Cashea pide textualmente construir para corrección financiera — idempotencia, conciliación, reintentos y estados de falla bien definidos. Este slice es la conciliación, y ya la hice en producción en Inviu contra dos systems of record. Acá la reconstruyo en mi propio dominio y puedo mostrar el código.
**Artefacto:** el mejor de todos. Es el que se enlaza directo con la experiencia real.

---

## 7. Protocolo multiagente

- **Claude Code (Fable 5):** slices de dominio y de diseño (S1, S2, S3, S6, S13). Donde hay ambigüedad de modelado.
- **Codex (GPT-5.6 Sol):** infra, manifests, scripts, tooling (S0, S11, S12).
- **Un solo agente por slice.** Cruzarlos en el mismo slice genera trabajo duplicado y decisiones inconsistentes.
- **Handoff entre agentes:** solo vía `STATUS.md`. Ningún agente asume contexto de la sesión del otro.
- **Cuando los dos producen sobre lo mismo:** mix explícito. No duplicar, marcar diferencias, consolidar en una versión final, y anotar la diferencia en el ADR si fue una decisión.

---

## 8. `STATUS.md` — template

```markdown
# STATUS — payments-lab
Actualizado: YYYY-MM-DD

## Slice actual
SN — nombre | sesión X de 2 | estado: explicando | rojo | implementando | review | artefacto

## Slices cerrados
- [x] S0 — andamio (2 sesiones) — artefacto: sí
- [ ] S1 — money

## Decisiones abiertas
- (lo que está sin resolver y bloquea)

## Deuda consciente
- (lo que dejé mal a propósito, y por qué)

## Preguntas que todavía no sé contestar
- (esta sección es la más importante del archivo: es el índice de lo que
  todavía me pueden romper en una entrevista)

## Próxima sesión
- (una sola línea, concreta)
```

La sección **"preguntas que todavía no sé contestar"** es la que hay que releer antes de cualquier entrevista.

---

## 9. Gate de costo para GCP

Antes de crear un solo recurso:

1. Cuenta con **budget alert a USD 10** y notificación por mail. Esto va primero, antes que nada.
2. Usar los créditos de free trial (USD 300) si están disponibles. El crédito de GKE de USD 74,40/mes cubre el fee de management de un cluster zonal o Autopilot, **no el compute de los pods**. El compute se paga aparte.
3. **Un solo cluster zonal o Autopilot.** Nada regional.
4. `scripts/gcp-teardown.sh` escrito **antes** de `gcp-setup.sh`, y probado.
5. **Todo se destruye el domingo a la noche.** Sin excepción. Si quedó algo prendido, el slice se considera fallado aunque el deploy haya funcionado.
6. Cuidado con lo que no aparece en el cluster: load balancers (por forwarding rule más ancho de banda) y logging arriba del free tier de 50 GiB/mes.

---

## 10. Prompt de arranque para el primer slice

> Contexto: leé `PROMPT-MAESTRO.md` completo, en especial la sección 1 (contrato pedagógico). Vamos a arrancar S0.
>
> S0 es andamio puro, así que acá sí podés escribir el código completo, pero al terminar me lo explicás archivo por archivo y me hacés tres preguntas para verificar que entendí.
>
> Entregables de S0:
> 1. Monorepo TypeScript strict con NestJS 11.1.x pinneado. Estructura según la sección 4, con `apps/payments-api` y `packages/money` vacíos.
> 2. `docker-compose.yml` con Postgres 17, Redpanda, Redis y Jaeger.
> 3. Un endpoint de health check.
> 4. Un test de integración con Testcontainers que levanta Postgres real, corre una migración y verifica la conexión. Tiene que fallar si Docker no está corriendo, con un mensaje claro.
> 5. Setup de migraciones con SQL plano. Nada de ORM.
> 6. `STATUS.md` inicial según el template de la sección 8.
>
> No escribas nada de dominio. No agregues librerías que no estén en la sección 3.
> Cuando termines S0, **parás**. No arranques S1.

---

## Nota final, para leerla cuando este proyecto empiece a comerse el bloque de outreach

Este bootcamp existe porque hay una entrevista de system design concreta del otro lado. Es la excepción justificada al anti-objetivo de "no construir portfolio nuevo que no sirva a un lead concreto": el lead es Cashea.

Pero la excepción tiene fecha. **El Tier 1 (S1 a S5) es lo que entra en la entrevista de system design.** Los Tiers 2 y 3 son el arco largo, y no deberían competir con el outreach una vez que la entrevista pasó.

Si el 15/8 llega y este repo tiene once slices cerrados y cero conversaciones nuevas de cliente, el bootcamp funcionó y el mes falló.