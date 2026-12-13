import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import preact from '@preact/preset-vite';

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
                bindings: { TEST_MIGRATIONS: migrations, DEV_LOG_OTP: '1', REVIEWER_EMAILS: 'rev@x.com' },
              },
            }),
          ],
          test: {
            name: 'worker',
            include: ['test/worker/**/*.test.ts'],
            setupFiles: ['./test/worker/setup.ts'],
          },
        },
        {
          plugins: [preact()],
          test: {
            name: 'web',
            environment: 'jsdom',
            setupFiles: ['./test/web/setup.ts'],
            include: ['test/shared/**/*.test.ts', 'test/web/**/*.test.{ts,tsx}'],
          },
        },
      ],
    },
  };
});
