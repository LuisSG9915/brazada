import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { manifest } from './src/web/pwa-manifest.ts';

export default defineConfig({
  plugins: [
    preact(),
    cloudflare(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/web',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      includeManifestIcons: false,
      manifest,
      injectManifest: { globPatterns: ['**/*.{js,css,html,png,woff2,svg,m4a}'] },
    }),
  ],
});
