## Pruebas, lint, tipos y formato
- `npm test`: todo. `npm run test:web` corre `test/shared` y `test/web` con `bun test`; `npm run test:worker` corre `test/worker` con Vitest (necesita `cloudflare:test`).
- Un solo archivo: `npx bun test --isolate test/web/hoy.test.tsx` o `npx vitest run test/worker/day.test.ts`. No uses `bun test` sin `--isolate` para toda la suite: falla.
- `npm run check` (tipos), `npm run lint`, `npm run fmt` (escribe) y `npm run fmt:check`. Opciones en `bunfig.toml`.
