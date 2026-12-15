import 'fake-indexeddb/auto';
import { it, expect, beforeEach } from 'vitest';
import { cacheMovementProfile, getMovementProfile, hydratePreferences } from '../../src/web/db/preferences';

beforeEach(() => localStorage.clear());

it.each([
  ['ausente', {}],
  ['null', { movement_profile: null }],
  ['inválido', { movement_profile: 'xyz' }],
])('hydratePreferences borra la caché si el perfil bajado trae movement_profile %s', async (_n, extra) => {
  cacheMovementProfile('gym');
  await hydratePreferences({ id: 'profile', ...extra });
  expect(getMovementProfile()).toBeNull();
});

it('hydratePreferences cachea el perfil de movimiento válido', async () => {
  await hydratePreferences({ id: 'profile', movement_profile: 'deporte' });
  expect(getMovementProfile()).toBe('deporte');
});
