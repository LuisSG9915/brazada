# Voz pregenerada Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La voz del reproductor de rutinas usa clips de KittenTTS 2 (`SpanishTango`) en lugar de `speechSynthesis`.

**Architecture:** Un script local genera clips `.m4a` y un manifiesto `texto → archivo`. `speakEs` reproduce los clips con el `AudioContext` existente y cae a `speechSynthesis` si falta alguno o falla la carga.

**Tech Stack:** Python 3.12 + `kittenml[mlx]==0.9.9`, `afconvert` (macOS), Web Audio, Preact, Vitest, vite-plugin-pwa.

**Spec:** `docs/superpowers/specs/2026-12-20-voz-pregenerada-design.md`

## Global Constraints

- Modelo `KittenML/kitten-tts-2`, backend `mlx`, voz `SpanishTango`.
- Clips AAC `.m4a` en `public/voz/`, convertidos con `afconvert -f m4af -d aac -b 32000`.
- N de 5 a 300 en pasos de 5.
- La firma `speakEs(text: string, mode: SoundMode, profile?: AudioProfile): void` no cambia.
- La app y CI no dependen de Python. Sin dependencias npm nuevas. La CSP (`public/_headers`) no cambia.
- Una frase se dice entera con clips o entera con `speechSynthesis`.
- Commits directos en `main`.

## Review Focus

- Llega una frase nueva mientras la anterior aún carga: la anterior no suena.
- Se silencia (`stopSpeech`) durante la carga: no suena nada.
- El clip no descarga o no decodifica (sin red antes del precache): habla `speechSynthesis`.
- `AudioContext` suspendido que no reanuda: habla `speechSynthesis`.
- Ejercicio sin clip dentro de «Descansa… Sigue X.»: la frase completa va a `speechSynthesis`.

---

### Task 1: Generar clips y manifiesto

**Files:**
- Create: `scripts/voz/generar.py`, `scripts/voz/README.md`
- Create (generados): `public/voz/*.m4a`, `src/web/voz-manifest.json`
- Create: `public/voz/Notice.txt`, `public/voz/LICENSE.md`
- Modify: `vite.config.ts` (`globPatterns` suma `m4a`)
- Test: `test/web/voz-manifest.test.ts`

**Interfaces:**
- Produces: `src/web/voz-manifest.json`, objeto `Record<string, string>`: texto exacto → nombre de archivo dentro de `/voz/`.

Claves del manifiesto (texto exacto que recibe `speakEs`, o una de sus dos mitades):

| Clave | Texto que se sintetiza |
|---|---|
| `1`, `2`, `3` | `Uno.`, `Dos.`, `Tres.` |
| `¡Vamos!`, `Rutina terminada. Buen trabajo.` | igual |
| `Voz activada` | `Voz activada.` |
| `Empieza, {N} segundos` | `Empieza, {N en palabras} segundos.` |
| `Descansa {N} segundos.` | `Descansa {N en palabras} segundos.` |
| `Sigue {nombre}.` | igual |

- [ ] **Step 1: Escribir la prueba que falla**

`test/web/voz-manifest.test.ts`, leyendo migraciones y `public/voz` con `node:fs` (`// @ts-ignore`, el tsconfig no carga tipos de Node):

- `cubre las frases fijas`: existen las claves `1`, `2`, `3`, `¡Vamos!`, `Rutina terminada. Buen trabajo.`, `Voz activada`.
- `cubre N de 5 a 300`: para cada N existen `Empieza, ${N} segundos` y `Descansa ${N} segundos.`.
- `cubre el catálogo`: para cada nombre de los `INSERT INTO exercises` de `migrations/*.sql` existe `Sigue ${nombre}.`; son al menos 157. Si alguna migración renombra con `UPDATE exercises SET name`, se usa el nombre final.
- `cada archivo existe y no está vacío`: `statSync('public/voz/' + archivo).size > 1000`.

- [ ] **Step 2:** `npx vitest run test/web/voz-manifest.test.ts`. Esperado: FAIL, no existe el manifiesto.

- [ ] **Step 3: Implementar `scripts/voz/generar.py`**

- Nombres: ejecutar `migrations/*.sql` en orden sobre `sqlite3` en memoria y leer `SELECT name FROM exercises WHERE owner_user_id IS NULL`.
- Archivo: primeros 12 hex de `sha1(voz + "|" + texto_sintetizado)` + `.m4a`. Los que ya existen se saltan.
- Cada clip: `generate(texto, voice="SpanishTango")` a WAV temporal y `afconvert`.
- Al final: escribir el manifiesto con claves ordenadas, borrar `.m4a` huérfanos e imprimir los clips de duración menor de 0.3 s o mayor de 8 s.
- `README.md`: crear venv, `pip install "kittenml[mlx]==0.9.9" soundfile`, correr el script.

- [ ] **Step 4: Generar** en segundo plano (unos 25 min, estimado). Si la Mac tiene ya el venv y la caché en el scratchpad, reutilizarlos con `HF_HOME`. Revisar de oído los clips reportados y `1`, `2`, `3`. Para repetir uno, borrar su archivo y volver a correr.

- [ ] **Step 5: Licencia y precache.** `LICENSE.md` es el del repositorio del modelo. `Notice.txt` contiene: `This Stellon Labs Model is licensed under the Stellon Labs Community License, Copyright ©  Stellon Labs Inc. All Rights Reserved`. Añadir `m4a` a `globPatterns`.

- [ ] **Step 6:** `npx vitest run test/web/voz-manifest.test.ts && npx vite build`. Esperado: PASS, el build termina y `grep -c 'voz/' dist/client/sw.js` es mayor que 0. Anotar el tamaño de `du -sh public/voz`.

- [ ] **Step 7:** Commit `feat(voz): clips de KittenTTS y manifiesto`.

### Task 2: Reproducir clips en `speakEs`

**Files:**
- Create: `src/web/voz-clips.ts`
- Modify: `src/web/workout-audio.ts` (`speakEs`, `stopSpeech`)
- Test: `test/web/voz-clips.test.ts`

**Interfaces:**
- Consumes: `voz-manifest.json`; `getContext()`, `ensureResumed(ctx)`.
- Produces en `voz-clips.ts`:
  - `clipsFor(text: string): string[] | null`, URLs `/voz/<archivo>`.
  - `playClips(ctx: AudioContext, urls: string[], gain: number, onFail: () => void): void`
  - `stopClips(): void`

`voz-clips.ts` no importa `workout-audio.ts` salvo `ensureResumed`.

- [ ] **Step 1: Escribir las pruebas que fallan** (mock de `AudioContext` con `createBufferSource`, `createGain`, `decodeAudioData`; `fetch` y `speechSynthesis` simulados)

- `clipsFor('¡Vamos!')` devuelve 1 URL.
- `clipsFor('Descansa 45 segundos. Sigue Lagartijas.')` devuelve 2 URL, en ese orden.
- `clipsFor('Descansa 47 segundos. Sigue Lagartijas.')` y `clipsFor('Descansa 45 segundos. Sigue Inventado.')` devuelven `null`.
- `speakEs` con clip: se llama `start` y no `speechSynthesis.speak`.
- `speakEs` sin clip: se llama `speechSynthesis.speak`.
- Dos `speakEs` seguidos con la primera carga pendiente: solo arranca el segundo.
- `stopSpeech()` con carga pendiente: ningún `start`, ningún `speak`.
- `stopSpeech()` durante la reproducción: se llama `stop` en la fuente.
- `fetch` rechaza, o responde `ok: false`: se llama `speechSynthesis.speak` con la frase completa.
- `resume()` rechaza con `state: 'suspended'`: se llama `speechSynthesis.speak`.
- Perfil `pool`: ganancia mayor que en `standard`.
- Modo `beeps` y `mute`: ni `fetch` ni `speak`.

- [ ] **Step 2:** `npx vitest run test/web/voz-clips.test.ts`. Esperado: FAIL.

- [ ] **Step 3: Implementar**

- `clipsFor`: primero clave exacta; si no, partir con `/^(Descansa \d+ segundos\.) (Sigue .+)$/` y exigir ambas mitades.
- `playClips`: un contador de generación invalida cargas viejas (`stopClips` lo incrementa). Cargar y decodificar todo antes de sonar y programar las fuentes una tras otra.
- `speakEs`: siempre `stopSpeech()` primero. Usa clips solo si hay `clipsFor(text)` y el contexto tiene `createBufferSource` y `decodeAudioData`; si no, el camino actual síncrono, que no debe cambiar (las pruebas existentes dependen de su `cancel` y retraso de 60 ms). Ganancia 1 en `standard`, 1.6 en `pool`.

- [ ] **Step 4:** `npm test && npm run typecheck`. Esperado: todo PASS.

- [ ] **Step 5:** Commit `feat(voz): reproducir clips pregenerados en la rutina`.

### Task 3: Atribución

**Files:**
- Modify: `src/web/screens/Perfil.tsx` (bloque «Seguridad y datos», junto a «Política de privacidad»)
- Test: la prueba web existente que renderiza Perfil

- [ ] **Step 1:** Prueba: Perfil muestra un enlace «Powered by KittenML» con `href="/voz/LICENSE.md"`.
- [ ] **Step 2:** Correrla. Esperado: FAIL.
- [ ] **Step 3:** Añadir el enlace como `<p class="muted">`, con `target="_blank" rel="noopener"`. Comprobar que el service worker no responde `/voz/*` con `index.html`; si lo hace, añadir `/^\/voz\//` al `denylist` de `src/web/sw.ts`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat(voz): atribución a KittenML`.

El despliegue (`npm run deploy`) queda fuera: se hace cuando Luis lo pida.
