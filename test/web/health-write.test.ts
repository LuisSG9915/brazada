import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { saveSample, requestAuthorization, checkAuthorization, native } = vi.hoisted(() => ({
  saveSample: vi.fn(async (_o: unknown) => undefined),
  requestAuthorization: vi.fn(),
  checkAuthorization: vi.fn(),
  native: { on: true },
}));
vi.mock('@capgo/capacitor-health', () => ({ Health: { saveSample, requestAuthorization, checkAuthorization } }));
vi.mock('../../src/web/health-connect', () => ({ isHealthConnectHost: () => native.on }));
vi.mock('../../src/web/consent-gate', () => ({
  isMinorProfile: vi.fn(async () => false),
  needsConsent: vi.fn(async () => false),
}));

import { localDb } from '../../src/web/db/local';
import { isMinorProfile } from '../../src/web/consent-gate';
import { disableHcWrite, enableHcWrite, getHcWrite, pushToHealthConnect } from '../../src/web/health-write';

const ALL = ['dietaryWater', 'dietaryEnergyConsumed', 'dietaryProtein'];
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

beforeEach(async () => {
  localStorage.clear();
  saveSample.mockClear();
  requestAuthorization.mockReset();
  checkAuthorization.mockReset();
  native.on = true;
  vi.mocked(isMinorProfile).mockResolvedValue(false);
  checkAuthorization.mockResolvedValue({ writeAuthorized: ALL });
  for (const t of ['water_log', 'meal', 'meal_item']) await localDb.table(t).clear();
  await localDb.meta.delete('hc_written');
});

async function turnOn() {
  requestAuthorization.mockResolvedValue({ writeAuthorized: ALL });
  localStorage.setItem('brazada.hc_write', JSON.stringify({ on: true, since: ago(60) }));
}

describe('health-write', () => {
  it('activar pide permiso de escritura y sin permiso no queda activo', async () => {
    requestAuthorization.mockResolvedValue({ writeAuthorized: [] });
    expect(await enableHcWrite()).toBe(false);
    expect(getHcWrite().on).toBe(false);
    requestAuthorization.mockResolvedValue({ writeAuthorized: ['dietaryWater'] });
    expect(await enableHcWrite()).toBe(true);
    expect(getHcWrite().on).toBe(true);
    expect(requestAuthorization).toHaveBeenCalledWith({ write: ALL });
    disableHcWrite();
    expect(getHcWrite().on).toBe(false);
  });

  it('apagado o fuera de Android no escribe nada', async () => {
    await localDb.table('water_log').put({ id: 'w1', ml: 250, logged_at: ago(10), local_date: '2026-12-18' });
    expect(await pushToHealthConnect()).toEqual({ water: 0, meals: 0 });
    await turnOn();
    native.on = false;
    expect(await pushToHealthConnect()).toEqual({ water: 0, meals: 0 });
    expect(saveSample).not.toHaveBeenCalled();
  });

  it('agua: escribe en litros solo lo posterior a la activación y no repite', async () => {
    await turnOn();
    await localDb.table('water_log').bulkPut([
      { id: 'w_old', ml: 500, logged_at: ago(600) },
      { id: 'w1', ml: 250, logged_at: ago(10) },
      { id: 'w_del', ml: 250, logged_at: ago(5), deleted_at: ago(1) },
    ]);
    expect((await pushToHealthConnect()).water).toBe(1);
    expect(saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'dietaryWater', value: 0.25, unit: 'liter' }),
    );
    expect((await pushToHealthConnect()).water).toBe(0);
    expect(saveSample).toHaveBeenCalledTimes(1);
  });

  it('comida: suma kcal y proteína de sus items; espera nutrientes del servidor y a que deje de editarse', async () => {
    await turnOn();
    await localDb.table('meal').put({ id: 'm1', eaten_at: ago(30), updated_at: ago(20) });
    await localDb.table('meal_item').put({ id: 'i1', meal_id: 'm1', grams: 100 }); // sin kcal todavía
    expect((await pushToHealthConnect()).meals).toBe(0);
    await localDb.table('meal_item').bulkPut([
      { id: 'i1', meal_id: 'm1', kcal: 300, protein_g: 20 },
      { id: 'i2', meal_id: 'm1', kcal: 150.4, protein_g: 5.26 },
    ]);
    expect((await pushToHealthConnect()).meals).toBe(1);
    expect(saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'dietaryEnergyConsumed', value: 450, unit: 'kilocalorie' }),
    );
    expect(saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'dietaryProtein', value: 25.3, unit: 'gram' }),
    );
    saveSample.mockClear();
    await localDb.table('meal').put({ id: 'm2', eaten_at: ago(5), updated_at: ago(0.1) });
    await localDb.table('meal_item').put({ id: 'i3', meal_id: 'm2', kcal: 100, protein_g: 1 });
    expect((await pushToHealthConnect()).meals).toBe(0); // recién guardada
  });

  it('modo suave: no publica calorías ni macros, pero sí el agua', async () => {
    await turnOn();
    localStorage.setItem('brazada.gentle_mode', '1');
    await localDb.table('water_log').put({ id: 'w1', ml: 250, logged_at: ago(10) });
    await localDb.table('meal').put({ id: 'm1', eaten_at: ago(30), updated_at: ago(20) });
    await localDb.table('meal_item').put({ id: 'i1', meal_id: 'm1', kcal: 300, protein_g: 20 });
    expect(await pushToHealthConnect()).toEqual({ water: 1, meals: 0 });
    expect(saveSample.mock.calls.every(([o]) => (o as { dataType: string }).dataType === 'dietaryWater')).toBe(true);
  });

  it('menor de edad: no escribe nada', async () => {
    await turnOn();
    vi.mocked(isMinorProfile).mockResolvedValue(true);
    await localDb.table('water_log').put({ id: 'w1', ml: 250, logged_at: ago(10) });
    expect(await pushToHealthConnect()).toEqual({ water: 0, meals: 0 });
    expect(saveSample).not.toHaveBeenCalled();
  });

  it('si el plugin falla no lanza ni marca como escrito', async () => {
    await turnOn();
    saveSample.mockRejectedValueOnce(new Error('HC caído'));
    await localDb.table('water_log').put({ id: 'w1', ml: 250, logged_at: ago(10) });
    expect(await pushToHealthConnect()).toEqual({ water: 0, meals: 0 });
    expect((await pushToHealthConnect()).water).toBe(1);
  });
});
