import { afterAll, afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/preact';

// Con un proceso por núcleo, 1 s (el valor por defecto) no siempre alcanza para que la pantalla se pinte.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => cleanup());

// Preact corre la limpieza de los efectos después de pintar: se espera antes de que jsdom desaparezca.
const realSetTimeout = globalThis.setTimeout;
afterAll(
  () =>
    new Promise<void>((resolve) => {
      realSetTimeout(resolve, 50);
    }),
);
