import 'fake-indexeddb/auto';
import { it, expect, beforeEach } from 'vitest';
import { localDb } from '../../src/web/db/local';
import { storeShared, SHARED_TEXT_KEY } from '../../src/web/share-intent';

beforeEach(async () => {
  await localDb.delete();
  await localDb.open();
});

it('texto compartido se guarda recortado a 500', async () => {
  expect(await storeShared({ kind: 'text', text: `  ${'a'.repeat(600)}  ` })).toBe(true);
  expect(((await localDb.meta.get(SHARED_TEXT_KEY))?.value as string).length).toBe(500);
});

it('rechaza formas inválidas: texto vacío, imagen que no es JPEG base64, tipo desconocido', async () => {
  expect(await storeShared({ kind: 'text', text: '   ' })).toBe(false);
  expect(await storeShared({ kind: 'text', text: 42 })).toBe(false);
  expect(await storeShared({ kind: 'image', dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' })).toBe(false);
  expect(await storeShared({ kind: 'image', dataUrl: 'javascript:alert(1)' })).toBe(false);
  expect(await storeShared({ kind: 'otro' })).toBe(false);
  expect(await localDb.meta.get(SHARED_TEXT_KEY)).toBeUndefined();
});
