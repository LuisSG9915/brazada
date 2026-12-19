import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { h } from 'preact';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const { apiFetch, syncNow, isNativePlatform, getPlatform, Health } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  syncNow: vi.fn(),
  isNativePlatform: vi.fn(() => false),
  getPlatform: vi.fn(() => 'web'),
  Health: {
    isAvailable: vi.fn(),
    checkAuthorization: vi.fn(),
    requestAuthorization: vi.fn(),
    readSamples: vi.fn(),
    queryWorkouts: vi.fn(),
  },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => isNativePlatform(),
    getPlatform: () => getPlatform(),
  },
  // Plugin nativo del sync en segundo plano (health-bg.ts): aquí siempre apagado.
  registerPlugin: () => ({ status: async () => ({ available: true, enabled: false, granted: false }), enable: async () => undefined }),
}));
vi.mock('@capgo/capacitor-health', () => ({ Health }));
vi.mock('../../src/web/api', () => ({ apiFetch: (...a: any[]) => apiFetch(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: (...a: any[]) => syncNow(...a) }));

import { buildPayload, bridgeType, hcSync, autoSyncHealthConnect, loadHcDiag, startHealthConnectWatch, stopHealthConnectWatch } from '../../src/web/health-connect';
import { HealthConnectCard } from '../../src/web/components/HealthConnectCard';
import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';
import { addDays } from '../../src/shared/dates';

const TZ = 'America/Mexico_City';
const s = (o: any) => ({ dataType: 'sleep', unit: 'minute', value: 0, ...o });

beforeEach(async () => {
  stopHealthConnectWatch();
  localStorage.clear();
  await localDb.table('wellness').clear();
  await localDb.meta.clear();
  apiFetch.mockReset();
  syncNow.mockReset();
  syncNow.mockResolvedValue({ sent: 0, received: 1 });
  isNativePlatform.mockReset();
  isNativePlatform.mockReturnValue(false);
  getPlatform.mockReset();
  getPlatform.mockReturnValue('web');
  Health.isAvailable.mockReset();
  Health.checkAuthorization.mockReset();
  Health.requestAuthorization.mockReset();
  Health.readSamples.mockReset();
  Health.queryWorkouts.mockReset();
  Health.readSamples.mockResolvedValue({ samples: [] });
  Health.queryWorkouts.mockResolvedValue({ workouts: [] });
});

it('mapea tipos de Health Connect a los del puente', () => {
  expect(bridgeType('swimmingPool')).toBe('swim_pool');
  expect(bridgeType('traditionalStrengthTraining')).toBe('strength');
  expect(bridgeType('runningTreadmill')).toBe('run');
  expect(bridgeType('soccer')).toBe('soccer');
  expect(bridgeType('americanFootball')).not.toBe('soccer');
  expect(bridgeType('yoga')).toBe('yoga');
});

it('arma el día: sueño por día de despertar, FC reposo, VFC promedio y entreno con FC', () => {
  const p = buildPayload('2026-12-09', TZ, {
    sleep: [
      s({ startDate: '2026-12-09T05:40:00Z', endDate: '2026-12-09T12:55:00Z', stages: [{ stage: 'deep', durationMinutes: 85 }, { stage: 'light', durationMinutes: 200 }] }),
      s({ startDate: '2026-12-09T20:00:00Z', endDate: '2026-12-09T20:30:00Z' }), // siesta corta, gana la larga
    ],
    restingHr: [{ startDate: '2026-12-09T14:00:00Z', endDate: '2026-12-09T14:00:00Z', value: 54.4 }] as any,
    hrv: [{ startDate: '2026-12-09T10:00:00Z', value: 40 }, { startDate: '2026-12-09T11:00:00Z', value: 50 }] as any,
    hr: [{ startDate: '2026-12-09T13:35:00Z', value: 130 }, { startDate: '2026-12-09T13:50:00Z', value: 150 }, { startDate: '2026-12-09T18:00:00Z', value: 60 }] as any,
    workouts: [{ workoutType: 'swimmingPool', duration: 3120, totalDistance: 2000.4, totalEnergyBurned: 480, startDate: '2026-12-09T13:30:00Z', endDate: '2026-12-09T14:22:00Z', platformId: 'hc-1' }],
  } as any);
  expect(p).toEqual({
    date: '2026-12-09', source: 'health_connect',
    sleep: { start: '2026-12-09T05:40:00Z', end: '2026-12-09T12:55:00Z', deep_min: 85, light_min: 200 },
    resting_hr: 54, hrv_ms: 45,
    workouts: [{ external_id: 'hc-1', type: 'swim_pool', start: '2026-12-09T13:30:00Z', duration_s: 3120, distance_m: 2000, avg_hr: 140, max_hr: 150, kcal: 480 }],
  });
});

it('sueño con fases: minutos por fase, despertares internos y segmentos', () => {
  const seg = (stage: string, a: string, b: string, m: number) => ({ stage, startDate: a, endDate: b, durationMinutes: m });
  const p: any = buildPayload('2026-12-09', TZ, {
    sleep: [s({ startDate: '2026-12-09T06:00:00Z', endDate: '2026-12-09T09:00:00Z', stages: [
      seg('awake', '2026-12-09T06:00:00Z', '2026-12-09T06:05:00Z', 5),
      seg('light', '2026-12-09T06:05:00Z', '2026-12-09T07:00:00Z', 55),
      seg('awake', '2026-12-09T07:00:00Z', '2026-12-09T07:10:00Z', 10),
      seg('deep', '2026-12-09T07:10:00Z', '2026-12-09T08:00:00Z', 49.6),
      seg('rem', '2026-12-09T08:00:00Z', '2026-12-09T08:55:00Z', 55.4),
      seg('awake', '2026-12-09T08:55:00Z', '2026-12-09T09:00:00Z', 5),
    ] })],
    restingHr: [], hrv: [], hr: [], workouts: [],
  } as any);
  expect(p.sleep).toMatchObject({ deep_min: 50, rem_min: 55, light_min: 55, awake_min: 20, awakenings: 1 });
  expect(p.sleep.stages).toHaveLength(6);
  expect(p.sleep.stages[1]).toEqual(['light', '2026-12-09T06:05:00Z', '2026-12-09T07:00:00Z']);
});

it('sin datos del día → null', () => {
  expect(buildPayload('2026-12-09', TZ, { sleep: [], restingHr: [], hrv: [], hr: [], workouts: [] })).toBeNull();
});

it('hcSync sube los datos y ejecuta syncNow para bajarlos a Dexie inmediatamente', async () => {
  localStorage.setItem('hc_backfilled', '1');
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 52 }] : [],
  }));
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));

  const r = await hcSync(TZ);
  expect(r.days).toBe(1);
  expect(r.samples).toBe(1); // la muestra de FC en reposo leída
  expect(r.error).toBeNull();
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(apiFetch).toHaveBeenCalledWith('/api/integrations/health-sync', expect.objectContaining({ method: 'POST' }));
  expect(syncNow).toHaveBeenCalledTimes(1);
});

it('hcSync ignora un fallo transitorio de syncNow sin fallar la sincronización ya subida', async () => {
  localStorage.setItem('hc_backfilled', '1');
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 55 }] : [],
  }));
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));
  syncNow.mockRejectedValueOnce(new Error('offline'));

  await expect(hcSync(TZ)).resolves.toMatchObject({ days: 1, error: null });
  expect(syncNow).toHaveBeenCalledTimes(1);
});

it('hcSync no llama syncNow si falla /api/integrations/health-sync y guarda el error como diagnóstico', async () => {
  localStorage.setItem('hc_backfilled', '1');
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 55 }] : [],
  }));
  apiFetch.mockResolvedValue(new Response('err', { status: 500 }));

  const r = await hcSync(TZ);
  expect(r).toMatchObject({ days: 0, samples: 1, error: 'health-sync 500' });
  expect(Date.parse(r.at)).not.toBeNaN();
  expect(syncNow).not.toHaveBeenCalled();
  // La marca de última sincronización no avanza: el reintento volverá a cubrir la misma ventana.
  expect(localStorage.getItem('hc_last_sync')).toBeNull();
  expect(await loadHcDiag()).toMatchObject({ error: 'health-sync 500', days: 0 });
});

it('hcSync guarda el diagnóstico en meta hc_diag y en localStorage, con permisos faltantes', async () => {
  localStorage.setItem('hc_backfilled', '1');
  Health.checkAuthorization.mockResolvedValue({
    readAuthorized: ['sleep', 'restingHeartRate', 'heartRateVariability', 'heartRate', 'workouts'],
  });
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 52 }] : [],
  }));
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));

  const r = await hcSync(TZ);
  expect(r.missingPermission).toEqual(['weight', 'steps']);
  expect(await localDb.meta.get('hc_diag')).toMatchObject({ value: { days: 1, samples: 1, error: null } });
  expect(JSON.parse(localStorage.getItem('hc_diag')!)).toMatchObject({ days: 1, error: null });
});

it('autoSyncHealthConnect ejecuta hcSync y baja datos con syncNow una sola vez', async () => {
  localStorage.setItem('hc_backfilled', '1');
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));

  await autoSyncHealthConnect(TZ);
  expect(syncNow).toHaveBeenCalledTimes(1);
});

it('el vigía reintenta el sync al volver la señal y el throttle de 6 h frena los repetidos', async () => {
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  Health.readSamples.mockResolvedValue({ samples: [] });
  Health.queryWorkouts.mockResolvedValue({ workouts: [] });
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));
  localStorage.setItem('hc_backfilled', '1');

  startHealthConnectWatch(TZ);
  window.dispatchEvent(new Event('online'));
  await waitFor(() => expect(syncNow).toHaveBeenCalledTimes(1));
  expect(localStorage.getItem('hc_last_sync')).toBeTruthy();

  // Segunda señal dentro de las 6 h: el throttle evita sincronizar otra vez.
  window.dispatchEvent(new Event('online'));
  await new Promise((r) => setTimeout(r, 30));
  expect(syncNow).toHaveBeenCalledTimes(1);

  // Pasadas las 6 h, el vigía sí vuelve a sincronizar.
  localStorage.setItem('hc_last_sync', String(Date.now() - 7 * 3_600_000));
  window.dispatchEvent(new Event('online'));
  await waitFor(() => expect(syncNow).toHaveBeenCalledTimes(2));
  stopHealthConnectWatch();
});

it('stopHealthConnectWatch deja de reintentar', async () => {
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  Health.readSamples.mockResolvedValue({ samples: [] });
  Health.queryWorkouts.mockResolvedValue({ workouts: [] });
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));
  localStorage.setItem('hc_backfilled', '1');

  startHealthConnectWatch(TZ);
  stopHealthConnectWatch();
  window.dispatchEvent(new Event('online'));
  await new Promise((r) => setTimeout(r, 30));
  expect(syncNow).not.toHaveBeenCalled();
});

it('HealthConnectCard dispara una sola llamada a syncNow al pulsar Sincronizar ahora', async () => {
  localStorage.setItem('hc_backfilled', '1');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 50 }] : [],
  }));
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));

  render(h(HealthConnectCard, {}));
  const btn = await screen.findByRole('button', { name: 'Sincronizar ahora' });
  fireEvent.click(btn);

  await waitFor(() => expect(screen.getByText('Listo: 1 día con datos.')).toBeTruthy());
  expect(syncNow).toHaveBeenCalledTimes(1);
});

it('HealthConnectCard muestra los días con datos del reloj, el último error y ofrece Reintentar', async () => {
  localStorage.setItem('hc_backfilled', '1');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  const today = todayLocal();
  await localDb.table('wellness').bulkPut([
    { id: today, local_date: today, sleep_h: 7.5 },
    { id: addDays(today, -1), local_date: addDays(today, -1), resting_hr: 54 },
    { id: addDays(today, -2), local_date: addDays(today, -2), hrv_ms: 60 },
    { id: addDays(today, -3), local_date: addDays(today, -3), sleep_quality: 3 }, // check-in sin datos del reloj: no cuenta
  ]);
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 55 }] : [],
  }));
  apiFetch.mockResolvedValue(new Response('err', { status: 500 }));

  render(h(HealthConnectCard, {}));
  expect(await screen.findByText(/de 7 con datos del reloj/)).toBeTruthy();
  expect(screen.getByText('3')).toBeTruthy(); // tres de los últimos siete días trajeron datos del reloj
  fireEvent.click(screen.getByRole('button', { name: 'Sincronizar ahora' }));
  await waitFor(() => expect(screen.getByText(/Último error: health-sync 500/)).toBeTruthy());
  expect(screen.getByText(/No se pudo completar la sincronización/)).toBeTruthy();
  expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
});

it('buildPayload incluye el último peso y los pasos del día', async () => {
  const { buildPayload } = await import('../../src/web/health-connect');
  const at = (value: number, h: number) => ({ value, startDate: `2026-12-12T${h}:00:00Z`, endDate: `2026-12-12T${h}:00:00Z` }) as any;
  const p = buildPayload('2026-12-12', 'America/Mexico_City', {
    sleep: [], restingHr: [], hrv: [], hr: [], workouts: [], weight: [at(71, 14), at(70.4, 20)], steps: { '2026-12-12': 8123 },
  });
  expect(p).toMatchObject({ weight_kg: 70.4, steps: 8123 });
});

const ALL = ['sleep', 'restingHeartRate', 'heartRateVariability', 'heartRate', 'workouts', 'weight', 'steps'];
/** FC en reposo de hoy; la VFC falla como lo hace el plugin sin permiso. */
function hrvFails() {
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => {
    if (dataType === 'heartRateVariability') throw new Error('SecurityException');
    return { samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 55 }] : [] };
  });
  apiFetch.mockImplementation(async () => new Response('{}', { status: 200 }));
}

it('un permiso negado no tumba el resto y la tarjeta dice cuál falta', async () => {
  localStorage.setItem('hc_backfilled', '1');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ALL.filter((t) => t !== 'heartRateVariability') });
  hrvFails();
  render(h(HealthConnectCard, {}));
  fireEvent.click(await screen.findByRole('button', { name: 'Sincronizar ahora' }));
  expect(await screen.findByText('Listo: 1 día con datos.')).toBeTruthy();
  expect(screen.getByText(/Sin permiso para leer: VFC/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Permitir datos faltantes' })).toBeTruthy();
});

it('con permiso concedido, un fallo de lectura sigue siendo error y no avanza la marca', async () => {
  localStorage.setItem('hc_backfilled', '1');
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ALL });
  hrvFails();
  expect(await hcSync(TZ)).toMatchObject({ error: 'SecurityException', missingPermission: [] });
  expect(localStorage.getItem('hc_last_sync')).toBeNull();
});

it('al conceder un permiso que faltaba se vuelve a leer el historial de 90 días', async () => {
  localStorage.setItem('hc_backfilled', '1');
  localStorage.setItem('hc_last_sync', String(Date.now()));
  await localDb.meta.put({ key: 'hc_diag', value: { days: 1, samples: 1, error: null, missingPermission: ['heartRateVariability'], at: 'x' } });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ALL });
  apiFetch.mockImplementation(async () => new Response('{}', { status: 200 }));
  await hcSync(TZ);
  const oldest = Math.min(...Health.readSamples.mock.calls.filter(([o]) => o.dataType === 'heartRateVariability').map(([o]) => Date.parse(o.startDate)));
  expect(Date.now() - oldest).toBeGreaterThan(85 * 86_400_000);
  expect(localStorage.getItem('hc_backfilled')).toBe('1');
});
