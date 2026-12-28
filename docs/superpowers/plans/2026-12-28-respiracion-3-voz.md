# Respiración 3: voz. Plan de implementación

**Goal:** Poder seguir una sesión con los ojos cerrados gracias a una voz opcional, apagada al inicio.

**Architecture:** Una función pura decide qué palabra toca en cada fase. Un reproductor propio carga los siete clips antes de empezar y los dispara en el instante de la fase; si un clip no está listo, no dice nada y suena la campana de siempre. No usa la cola de clips del entrenamiento.

**Spec:** [Respiración guiada que se adapta](../specs/2026-12-27-respiracion-guiada-adaptativa-design.md), entrega 3.

## Global Constraints

- Modos «No», «Al inicio» y «Toda la sesión»; empieza en «No». Con «No» no se descarga nada.
- Nunca habla la voz del sistema.
- Frases y límites: los de la tabla del diseño, iguales en `scripts/voz/generar.py` y `src/shared/breath/voice.ts`.
- La campana solo se omite si la voz de verdad habló.
- Commits por ruta en `main`, sin push.

## Review Focus

1. Sin conexión y sin clips: la campana y el lector de pantalla siguen, y una nota lo explica.
2. Fase más corta que la palabra por «Más rápido»: no se dice.
3. «Otra vez» justo al terminar: ni la frase ni la campana final pisan la nueva sesión.
4. Empezar con todo en silencio, activar solo la voz, silenciar y reactivar.
5. La app pasa al fondo durante la cuenta 3-2-1 mientras habla.

## Tareas

- [x] Generar los clips y comprobar su duración en `test/web/voz-manifest.test.ts`.
- [x] `src/shared/breath/voice.ts`: `VOICE_MODES`, `VOICE_LABEL`, `BREATH_WORDS`, `phaseWord(mode, state)`.
- [x] `src/web/breath/voice.ts`: `createBreathVoice()` con `download()`, `prepare()`, `say(word, maxMs?)` y `stop()`.
- [x] `use-run.ts`: decir, callar y restaurar; `RunView.spoken` para el lector de pantalla.
- [x] Selector antes de empezar y en los controles de la sesión; preferencia guardada en el teléfono.
- [x] Privacidad en la app y en la página pública.
- [x] Pruebas completas, 320 px y revisión nueva.

**Pendiente de una persona:** escuchar los siete clips en un teléfono, con y sin audífonos y con cada fondo, antes de publicar.
