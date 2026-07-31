# Reglas para agentes — payments-lab

**Antes de escribir una sola línea, leé `PROMPT-MAESTRO.md` y `STATUS.md` completos.**
`PROMPT-MAESTRO.md` es el contrato. Este archivo es solo el resumen operativo.

## La regla que no se rompe

El agente escribe todo el código, incluida la lógica de dominio. Lo que **no** puede
hacer es entregar código que Lautaro no pueda defender en una entrevista.

La métrica de éxito de un slice no es "los tests pasan": es **la prueba del pizarrón**
— Lautaro dibuja y explica el slice en 90 segundos sin mirar el código. Un slice con
tests en verde que no pasa esa prueba está sin cerrar.

De eso se deriva lo único que sigue siendo obligatorio:

- Cada slice arranca con la explicación del concepto y **al menos dos alternativas con
  sus trade-offs**, antes del código.
- Cada decisión con alternativa real deja un ADR en `docs/adr/`.
- Cada slice deja su artefacto de entrevista en `docs/slices/`, con la estructura fija
  de la sección 6 del contrato.
- Cada slice cierra con un review adversarial: el agente hace de entrevistador senior
  hostil sobre su propio código y busca el modo de falla no considerado.
- **No escribir código que no se pueda explicar en 90 segundos sin mirar la pantalla.**
  Si una pieza necesita ser inteligente, va con un comentario que diga por qué.

## Protocolo de cada slice, en orden

1. Explicar el concepto + **al menos dos alternativas con trade-offs**. Sin código.
2. Tests primero, según la spec del slice. Que se vea qué invariante protege cada uno.
3. Implementación.
4. Review adversarial del agente sobre lo que acaba de escribir.
5. Artefacto de entrevista en `docs/slices/` + ADR si hubo decisión con alternativa real.
6. `STATUS.md` actualizado.

## Reglas operativas

- **Un slice por vez.** Nunca arrancar el siguiente sin pedido explícito.
- **Idioma:** todo el código, identificadores, comentarios y mensajes de commit en
  **inglés**. La conversación con Lautaro en **español rioplatense**.
- **Handoff entre agentes:** solo vía `STATUS.md`. Ningún agente asume contexto del otro.
- **No agregar librerías** que no estén en la sección 3 del `PROMPT-MAESTRO.md`.
- **No refactorizar un slice cerrado** salvo que un slice nuevo lo exija.
- **Nada de ORM en el camino del dinero.** Driver `pg` + SQL a mano.
- Montos siempre como enteros en unidad menor (`BIGINT`), nunca float, nunca `NUMERIC`
  para aritmética caliente.
- Commits chicos, `pnpm typecheck` en verde antes de avanzar.
- Actualizar `STATUS.md` al cerrar cada slice, incluida la sección "preguntas que todavía
  no sé contestar".

## Reparto por agente (sección 7 del contrato)

- **Claude Code:** slices de dominio y diseño — S1, S2, S3, S6, S13.
- **Codex:** infra, manifests, scripts, tooling — S0, S11, S12.
- Un solo agente por slice. Cruzarlos duplica trabajo y genera decisiones inconsistentes.
