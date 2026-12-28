# Respiración 4: sugerencia que aprende. Plan de implementación

**Goal:** Que «Sugerido ahora» prefiera el ritmo con el que sueles terminar mejor en ese momento del día, y lo diga.

**Architecture:** Una función pura compara el cambio de ánimo por ritmo con las sesiones guardadas en el teléfono. Actúa después de la regla de contexto y antes del filtro de cuidado. Sin datos suficientes, la sugerencia es la de siempre.

**Spec:** [Respiración guiada que se adapta](../specs/2026-12-27-respiracion-guiada-adaptativa-design.md), entrega 4.

## Global Constraints

- SOS y entreno reciente siempre ganan.
- Con datos insuficientes, la sugerencia no cambia.
- El cuidado filtra antes de comparar y otra vez al final.
- Todo se calcula en el teléfono; sin migraciones ni cambios en lo que se guarda.
- El texto dice «sueles terminar mejor con», nunca «te ayuda».
- Commits por ruta en `main`, sin push.

## Review Focus

1. Diferencia exacta de 0.5 con promedios que no son exactos en binario.
2. Dos ritmos empatados como mejores, ninguno el de la regla.
3. El ritmo de la regla es 4-7-8, pero el cuidado lo cambia por Suave: la comparación es contra Suave.
4. Sesión guardada a las 4:59 o 21:00 en la zona de la persona, no en UTC.
5. Al guardar el ánimo final, la sugerencia se actualiza sin salir de la pantalla.

## Tareas

- [x] `src/shared/breath/learning.ts`: `learnedPattern(rows, context)` y `withLearning(suggestion, rows, context)`.
- [x] `use-suggestion.ts`: leer 90 días por índice y aplicar regla, aprendizaje y cuidado, en ese orden.
- [x] Interruptor «Aprender de mis sesiones» en Ajustes, encendido al inicio y guardado en el teléfono.
- [x] Privacidad en la app y en la página pública.
- [x] Pruebas completas, revisión en pantalla y revisión nueva.
