import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

// Solo test/worker: test/shared y test/web corren con `bun test` (ver bunfig.toml).
export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              remoteBindings: false,
              wrangler: { configPath: './wrangler.jsonc' },
              miniflare: {
                // Los WEBAUTHN_* fijan el dominio de producción: `.dev.vars` los cambia a localhost.
                bindings: {
                  TEST_MIGRATIONS: migrations,
                  DEV_LOG_OTP: '1',
                  REVIEWER_EMAILS: 'rev@x.com',
                  WEBAUTHN_RP_ID: 'brazada.lectal.app',
                  WEBAUTHN_ORIGIN: 'https://brazada.lectal.app',
                },
              },
            }),
          ],
          test: {
            name: 'worker',
            include: ['test/worker/**/*.test.ts'],
            setupFiles: ['./test/worker/setup.ts'],
          },
        },
      ],
    },
  };
});
