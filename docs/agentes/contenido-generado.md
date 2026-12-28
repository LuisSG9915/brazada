# Archivos generados, voz y videos

Léelo antes de cambiar ejercicios, videos o frases de voz.

- `src/shared/exercise-meta.ts`, `src/shared/exercise-videos.ts` y `src/web/voz-manifest.json` se generan con `scripts/` (el uso está en la cabecera de cada script o, para la voz, en su README). No los edites a mano.
- Una frase de voz o un ejercicio nuevo necesita su clip en `public/voz/`, que solo se genera en Mac con Apple silicon (`scripts/voz/README.md`). `test/web/voz-manifest.test.ts` falla si falta.
- Los videos de ejercicios viven en R2, no en git: `docs/produccion-videos-ejercicios.md`.
