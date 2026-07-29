# Reglas para agentes — payments-lab

**Antes de escribir una sola línea, leé `PROMPT-MAESTRO.md` y `STATUS.md` completos.**
`PROMPT-MAESTRO.md` es el contrato. Este archivo es solo el resumen operativo.

## La regla que no se rompe

Este repo existe para que **Lautaro** aprenda, no para que un agente produzca código.
Si el agente escribe la lógica de dominio, el proyecto falla aunque los tests pasen.

| Escribe el agente | Escribe Lautaro |
|---|---|
| Scaffolding, config, Compose, migraciones vacías | Toda la lógica de dominio |
| Tests en rojo, según spec dictada por él | El código que los pone en verde |
| Explicaciones y comparativas de alternativas | Las decisiones de diseño |
| Code review adversarial | Los ADRs |
| Scripts de carga, fault injection, tooling | La explicación verbal de cada slice |

**Excepción única:** infra pura y aburrida (manifests de K8s, Dockerfiles, configs de
OTel, andamio de S0). El agente la escribe completa, pero después la explica línea por
línea.

## Protocolo de cada slice, en orden

1. Explicar el concepto + **al menos dos alternativas con trade-offs**. Sin código.
2. Lautaro reformula con sus palabras. Si no puede, volver a 1.
3. Tests en rojo según la spec que él dicta.
4. **Implementa él.** Si se traba más de 30 minutos: una pista, no la solución.
5. Review adversarial (entrevistador senior hostil, buscar el modo de falla no considerado).
6. Él escribe el artefacto de entrevista en `docs/slices/`. El agente lo critica.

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
