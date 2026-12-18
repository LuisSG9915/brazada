import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';

const { plugin, isNativePlatform } = vi.hoisted(() => ({
  plugin: { update: vi.fn(async () => {}), clear: vi.fn(async () => {}) },
  isNativePlatform: vi.fn(() => true),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform }, registerPlugin: () => plugin }));

import { clearLocalData } from '../../src/web/db/local';

it('clearLocalData vacía el widget: no quedan datos tras cerrar sesión o borrar la cuenta', async () => {
  await clearLocalData();
  expect(plugin.clear).toHaveBeenCalledTimes(1);
});

it('un fallo del widget no impide borrar los datos locales; en la web no se llama', async () => {
  plugin.clear.mockReset();
  plugin.clear.mockRejectedValueOnce(new Error('UNIMPLEMENTED'));
  await expect(clearLocalData()).resolves.toBeUndefined();
  isNativePlatform.mockReturnValue(false);
  await clearLocalData();
  expect(plugin.clear).toHaveBeenCalledTimes(1);
});
