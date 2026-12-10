/// <reference types="vite/client" />
declare module '*.css';

// El `env` de cloudflare:test (pruebas del Worker) usa los mismos bindings que la app.
declare namespace Cloudflare {
  interface Env extends BrazadaEnv {}
}
type BrazadaEnv = import('./worker/env').Env & { TEST_MIGRATIONS: import('@cloudflare/vitest-plugin').D1Migration[] };
