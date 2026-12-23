# Animaciones propias de ejercicios: plan

**Spec:** `docs/superpowers/specs/2026-12-23-animaciones-ejercicios-design.md`

**Arquitectura:** `src/web/exercise-anim/` es puro (`body.ts` maniquí y dibujo, `moves.ts` los movimientos por id, `index.ts` tiempo y cuadro). `ExerciseAnim.tsx` lo reproduce. `ExerciseImages` elige animación o fotos según el id. Se importa de forma estática: el service worker ya guarda el JS.

- [ ] **1. Motor y 24 movimientos.** `test/web/exercise-anim.test.ts`: huesos de largo constante, sin articulaciones al revés, apoyos fijos, nada bajo el piso, bucle continuo, todo dentro del cuadro. Revisión visual contra fotos y pasos.
- [ ] **2. Reproductor.** `ExerciseAnim({ move, name, paused? })`: Pausar, Lento, texto de fase; quieto con movimiento reducido hasta tocarlo; solo avanza si está en pantalla.
- [ ] **3. Integración.** `ExerciseImages` recibe `id` y `photosToggle`. Pasar el id en ficha, sesión, sugerencia (tres usos), registro, reproductor y programas; quitar las condiciones `images.length > 0`, porque `ex_bird_dog` no tiene fotos. En el reproductor, `key` por ejercicio y `paused` solo cuando se pausa la rutina.
- [ ] **4. Comprobación.** Suite completa, tipos, build y prueba en la app local en claro y oscuro.
- [ ] **5. Página con los 24 para aprobación.** Sin desplegar.
