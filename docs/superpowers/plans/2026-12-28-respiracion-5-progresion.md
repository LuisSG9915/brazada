# Respiración 5: progresión. Plan de implementación

**Goal:** Ofrecer, sin insistir, pasar de 3 a 5 minutos cuando un ritmo ya se practica con regularidad.

**Architecture:** Una función pura decide si toca preguntar. La pantalla final muestra la pregunta y guarda la respuesta en el teléfono. La duración aceptada es la inicial de ese ritmo y también la de su sugerencia.

**Spec:** [Respiración guiada que se adapta](../specs/2026-12-27-respiracion-guiada-adaptativa-design.md), entrega 5.

## Decisiones de este plan

- Coherente no pregunta: ya empieza en 5 minutos.
- En Caja, solo cuentan las sesiones con los mismos segundos por lado.
- «De noche» incluye las sesiones que vienen de Buenas noches, aunque sea antes de las 21:00.
- Un enlace con duración, como el de Buenas noches, sigue teniendo prioridad.
- Ajustes permite volver a las duraciones iniciales, para que un «Sí» no sea irreversible. El diseño no lo pedía.

## Review Focus

1. La pregunta aparece y luego se elige un ánimo final bajo: desaparece y no gasta los 30 días.
2. Pregunta ignorada: cerrar la pantalla sin responder también espera 30 días.
3. Aceptar y tocar «Otra vez»: la sesión nueva dura 5 minutos.
4. Datos locales dañados: no se rompe la pantalla ni se cambia ninguna duración.
5. Nunca alarga retenciones ni ofrece 10 minutos.

## Tareas

- [x] `src/shared/breath/progress.ts`: `shouldOfferFive(input)` y `withAcceptedMinutes(suggestion, minutes)`.
- [x] `src/web/breath/progress-store.ts`: duración aceptada y fecha de la última pregunta.
- [x] `src/web/breath/FiveMinutesOffer.tsx`: pregunta y respuesta en el resumen.
- [x] Conectar pantalla, sugerencia, Ajustes y Privacidad.
- [x] Pruebas completas, revisión en pantalla y revisión nueva.
