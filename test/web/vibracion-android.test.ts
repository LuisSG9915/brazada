import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => ({ native: true, plugin: true, vibrate: vi.fn(async (_o: { pattern: number[] }) => {}) }));
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
    isPluginAvailable: (name: string) => name === 'Vibration' && cap.plugin,
  },
  registerPlugin: () => ({ vibrate: cap.vibrate }),
}));

import { buzz, canVibrate } from '../../src/web/vibration';
import { playHaptic } from '../../src/web/breath/haptics';

const motor = vi.fn(() => true);
beforeEach(() => {
  cap.native = true;
  cap.plugin = true;
  cap.vibrate.mockClear();
  motor.mockClear();
  (navigator as any).vibrate = motor;
});
afterEach(() => {
  delete (navigator as any).vibrate;
});

it('en la app Android vibra por la vía propia y no por la del navegador, que el teléfono puede descartar', () => {
  buzz([90, 70, 90]);
  buzz(35);
  playHaptic('exhale', true);
  expect(cap.vibrate.mock.calls.map((c) => c[0].pattern)).toEqual([[90, 70, 90], [35], [140]]);
  expect(motor).not.toHaveBeenCalled();
});

it('apagar la vibración también corta la de Android', () => {
  buzz(0);
  expect(cap.vibrate).toHaveBeenCalledWith({ pattern: [0] });
});

it('un APK anterior o el navegador siguen con navigator.vibrate', () => {
  cap.plugin = false;
  buzz([90, 70, 90]);
  cap.native = false;
  cap.plugin = true;
  buzz(40);
  expect(motor.mock.calls).toEqual([[[90, 70, 90]], [40]] as any);
  expect(cap.vibrate).not.toHaveBeenCalled();
});

it('se puede vibrar con la vía propia aunque el navegador no sepa; sin ninguna, no', () => {
  delete (navigator as any).vibrate;
  expect(canVibrate()).toBe(true);
  cap.plugin = false;
  expect(canVibrate()).toBe(false);
  expect(() => buzz(40)).not.toThrow();
});
