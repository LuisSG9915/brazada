<!-- graphicle:start (added by graphicle setup; graphicle disconnect removes it) -->
## Graphicle
Use the `graphicle` MCP server for where or how something works, for questions across files or history, and before changing unfamiliar code: `recall_project` or `query_graph` with the question, then `get_node` and `get_neighbors` for one symbol; answers cite file and lines. For an exact identifier you already know, grep is enough.
Without the server, run `graphicle context "<question>"` in a terminal.
<!-- graphicle:end -->

## Pruebas, lint, tipos y formato
- `npm test`: todo. `npm run test:web` corre `test/shared` y `test/web` con `bun test`; `npm run test:worker` corre `test/worker` con Vitest (necesita `cloudflare:test`).
- Un solo archivo: `npx bun test --isolate test/web/hoy.test.tsx` o `npx vitest run test/worker/day.test.ts`. No uses `bun test` sin `--isolate` para toda la suite: falla.
- `npm run check` (tipos), `npm run lint`, `npm run fmt` (escribe) y `npm run fmt:check`. Opciones en `bunfig.toml`.
