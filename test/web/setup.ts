import { afterAll, afterEach } from 'vitest';
import { cleanup } from '@testing-library/preact';

afterEach(() => cleanup());

// Preact corre la limpieza de los efectos después de pintar: se espera antes de que jsdom desaparezca.
const realSetTimeout = globalThis.setTimeout;
afterAll(() => new Promise<void>((resolve) => { realSetTimeout(resolve, 50); }));
