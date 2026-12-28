import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { h } from 'preact';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const { apiFetch, syncNow, isNativePlatform, getPlatform, Health, bgStatus } = vi.hoisted(() => ({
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
    queryAggregated: vi.fn(),
  },
  bgStatus: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => isNativePlatform(),
    getPlatform: () => getPlatform(),
  },
  // Plugin nativo del sync en segundo plano (health-bg.ts): aquí siempre apagado.
  registerPlugin: () => ({ status: () => bgStatus(), enable: async () => undefined }),
}));
vi.mock('@capgo/capacitor-health', () => ({ Health }));
vi.mock('../../src/web/api', () => ({ apiFetch: (...a: any[]) => apiFetch(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: (...a: any[]) => syncNow(...a) }));

import {
  buildPayload,
  bridgeType,
  hcSync,
  autoSyncHealthConnect,
  loadHcDiag,
  startHealthConnectWatch,
  stopHealthConnectWatch,
} from '../../src/web/health-connect';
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
  Health.queryAggregated.mockReset();
  Health.queryAggregated.mockResolvedValue({ samples: [] });
  bgStatus.mockReset();
  bgStatus.mockResolvedValue({ available: true, enabled: false, granted: false });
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
      s({
        startDate: '2026-12-09T05:40:00Z',
        endDate: '2026-12-09T12:55:00Z',
        stages: [
          { stage: 'deep', durationMinutes: 85 },
          { stage: 'light', durationMinutes: 200 },
        ],
      }),
      s({ startDate: '2026-12-09T20:00:00Z', endDate: '2026-12-09T20:30:00Z' }), // siesta corta, gana la larga
    ],
    restingHr: [{ startDate: '2026-12-09T14:00:00Z', endDate: '2026-12-09T14:00:00Z', value: 54.4 }] as any,
    hrv: [
      { startDate: '2026-12-09T10:00:00Z', value: 40 },
      { startDate: '2026-12-09T11:00:00Z', value: 50 },
    ] as any,
    hr: [
      { startDate: '2026-12-09T13:35:00Z', value: 130 },
      { startDate: '2026-12-09T13:50:00Z', value: 150 },
      { startDate: '2026-12-09T18:00:00Z', value: 60 },
    ] as any,
    workouts: [
      {
        workoutType: 'swimmingPool',
        duration: 3120,
        totalDistance: 2000.4,
        totalEnergyBurned: 480,
        startDate: '2026-12-09T13:30:00Z',
        endDate: '2026-12-09T14:22:00Z',
        platformId: 'hc-1',
      },
    ],
  } as any);
  expect(p).toEqual({
    date: '2026-12-09',
    source: 'health_connect',
    sleep: { start: '2026-12-09T05:40:00Z', end: '2026-12-09T12:55:00Z', deep_min: 85, light_min: 200 },
    resting_hr: 54,
    hrv_ms: 45,
    workouts: [
      {
        external_id: 'hc-1',
        type: 'swim_pool',
        start: '2026-12-09T13:30:00Z',
        duration_s: 3120,
        distance_m: 2000,
        avg_hr: 140,
        max_hr: 150,
        kcal: 480,
      },
    ],
  });
});

it('sueño con fases: minutos por fase, despertares internos y segmentos', () => {
  const seg = (stage: string, a: string, b: string, m: number) => ({
    stage,
    startDate: a,
    endDate: b,
    durationMinutes: m,
  });
  const p: any = buildPayload('2026-12-09', TZ, {
    sleep: [
      s({
        startDate: '2026-12-09T06:00:00Z',
        endDate: '2026-12-09T09:00:00Z',
        stages: [
          seg('awake', '2026-12-09T06:00:00Z', '2026-12-09T06:05:00Z', 5),
          seg('light', '2026-12-09T06:05:00Z', '2026-12-09T07:00:00Z', 55),
          seg('awake', '2026-12-09T07:00:00Z', '2026-12-09T07:10:00Z', 10),
          seg('deep', '2026-12-09T07:10:00Z', '2026-12-09T08:00:00Z', 49.6),
          seg('rem', '2026-12-09T08:00:00Z', '2026-12-09T08:55:00Z', 55.4),
          seg('awake', '2026-12-09T08:55:00Z', '2026-12-09T09:00:00Z', 5),
        ],
      }),
    ],
    restingHr: [],
    hrv: [],
    hr: [],
    workouts: [],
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
  Health.checkAuthorization.mockResolvedValue({
    readAuthorized: ['sleep', 'restingHeartRate', 'heartRateVariability', 'heartRate', 'workouts'],
  });
  const nowIso = new Date().toISOString();
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'restingHeartRate' ? [{ startDate: nowIso, endDate: nowIso, value: 52 }] : [],
  }));
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));

  const r = await hcSync(TZ);
  expect(r.missingPermission).toEqual(['weight', 'steps', 'calories']);
  expect(await localDb.meta.get('hc_diag')).toMatchObject({ value: { days: 1, samples: 1, error: null } });
  expect(JSON.parse(localStorage.getItem('hc_diag')!)).toMatchObject({ days: 1, error: null });
});

it('autoSyncHealthConnect ejecuta hcSync y baja datos con syncNow una sola vez', async () => {
  localStorage.setItem('hc_backfilled', '1');
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));

  await autoSyncHealthConnect(TZ);
  expect(syncNow).toHaveBeenCalledTimes(1);
});

it('tras un fallo espera antes de reintentar solo; al volver la señal, no', async () => {
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  const day = todayLocal();
  Health.readSamples.mockImplementation(async ({ dataType }: any) => ({
    samples:
      dataType === 'sleep'
        ? [s({ startDate: `${addDays(day, -1)}T05:00:00Z`, endDate: `${addDays(day, -1)}T12:00:00Z`, value: 420 })]
        : [],
  }));
  Health.queryWorkouts.mockResolvedValue({ workouts: [] });
  apiFetch.mockRejectedValue(new Error('sin red'));
  await autoSyncHealthConnect(TZ);
  const calls = Health.isAvailable.mock.calls.length;
  await autoSyncHealthConnect(TZ);
  expect(Health.isAvailable.mock.calls.length).toBe(calls);
  startHealthConnectWatch(TZ);
  window.dispatchEvent(new Event('online'));
  await waitFor(() => expect(Health.isAvailable.mock.calls.length).toBeGreaterThan(calls));
  stopHealthConnectWatch();
});

it('dos sincronizaciones a la vez comparten la misma lectura', async () => {
  localStorage.setItem('hc_backfilled', '1');
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  Health.isAvailable.mockResolvedValue({ available: true });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ['sleep'] });
  Health.readSamples.mockResolvedValue({ samples: [] });
  Health.queryWorkouts.mockResolvedValue({ workouts: [] });
  apiFetch.mockResolvedValue(new Response('{}', { status: 200 }));
  const [a, b] = await Promise.all([hcSync(TZ), hcSync(TZ)]);
  expect(a).toBe(b);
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');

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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');

  startHealthConnectWatch(TZ);
  stopHealthConnectWatch();
  window.dispatchEvent(new Event('online'));
  await new Promise((r) => setTimeout(r, 30));
  expect(syncNow).not.toHaveBeenCalled();
});

it('HealthConnectCard dispara una sola llamada a syncNow al pulsar Sincronizar ahora', async () => {
  localStorage.setItem('hc_backfilled', '1');
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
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
  const at = (value: number, h: number) =>
    ({ value, startDate: `2026-12-12T${h}:00:00Z`, endDate: `2026-12-12T${h}:00:00Z` }) as any;
  const p = buildPayload('2026-12-12', 'America/Mexico_City', {
    sleep: [],
    restingHr: [],
    hrv: [],
    hr: [],
    workouts: [],
    weight: [at(71, 14), at(70.4, 20)],
    steps: { '2026-12-12': 8123 },
  });
  expect(p).toMatchObject({ weight_kg: 70.4, steps: 8123 });
});

const ALL = [
  'sleep',
  'restingHeartRate',
  'heartRateVariability',
  'heartRate',
  'workouts',
  'weight',
  'steps',
  'calories',
];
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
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
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ALL });
  hrvFails();
  expect(await hcSync(TZ)).toMatchObject({ error: 'SecurityException', missingPermission: [] });
  expect(localStorage.getItem('hc_last_sync')).toBeNull();
});

it('al conceder un permiso que faltaba se vuelve a leer el historial de 90 días', async () => {
  localStorage.setItem('hc_backfilled', '1');
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
  localStorage.setItem('hc_last_sync', String(Date.now()));
  await localDb.meta.put({
    key: 'hc_diag',
    value: { days: 1, samples: 1, error: null, missingPermission: ['heartRateVariability'], at: 'x' },
  });
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ALL });
  apiFetch.mockImplementation(async () => new Response('{}', { status: 200 }));
  await hcSync(TZ);
  const oldest = Math.min(
    ...Health.readSamples.mock.calls
      .filter(([o]) => o.dataType === 'heartRateVariability')
      .map(([o]) => Date.parse(o.startDate)),
  );
  expect(Date.now() - oldest).toBeGreaterThan(85 * 86_400_000);
  expect(localStorage.getItem('hc_backfilled')).toBe('1');
});

/** Lecturas de FC cada `stepMin` minutos desde `start`. */
const beats = (start: string, stepMin: number, values: number[]) =>
  values.map((value, i) => {
    const t = new Date(Date.parse(start) + i * stepMin * 60_000).toISOString();
    return { startDate: t, endDate: t, value };
  }) as any[];
const NIGHT = { startDate: '2026-12-09T06:00:00Z', endDate: '2026-12-09T12:00:00Z' };
const dayWith = (o: any) =>
  buildPayload('2026-12-09', TZ, {
    sleep: [s(NIGHT)],
    restingHr: [],
    hrv: [],
    hr: [],
    workouts: [],
    ...o,
  } as any) as any;

it('sin FC en reposo del reloj, la estima con el percentil 20 de la FC durante el sueño', () => {
  // 21 lecturas, una por cubeta: 50..70; el percentil 20 es la quinta más baja (índice 4).
  const values = Array.from({ length: 21 }, (_, i) => 70 - i);
  expect(dayWith({ nightHr: { '2026-12-09': beats(NIGHT.startDate, 10, values) } }).resting_hr).toBe(54);
});

it('la FC en reposo que sí mide el reloj gana a la estimada', () => {
  const nightHr = { '2026-12-09': beats(NIGHT.startDate, 10, Array(20).fill(50)) };
  expect(dayWith({ nightHr, restingHr: [{ startDate: '2026-12-09T14:00:00Z', value: 61 }] }).resting_hr).toBe(61);
});

it('una ráfaga de lecturas pesa como una sola cubeta de 5 minutos', () => {
  const burst = beats(NIGHT.startDate, 0.05, Array(90).fill(45)); // 90 lecturas en 4.5 min
  const rest = beats('2026-12-09T06:10:00Z', 10, Array(20).fill(60));
  expect(dayWith({ nightHr: { '2026-12-09': [...burst, ...rest] } }).resting_hr).toBe(60);
});

it('ignora lecturas imposibles o fuera de la noche', () => {
  const ok = beats(NIGHT.startDate, 10, Array(20).fill(58));
  const bad = [
    ...beats('2026-12-09T09:30:00Z', 5, Array(20).fill(20)),
    ...beats('2026-12-09T12:00:00Z', 5, Array(20).fill(40)),
  ];
  expect(dayWith({ nightHr: { '2026-12-09': [...ok, ...bad] } }).resting_hr).toBe(58);
});

it('no estima con menos de 12 cubetas ni con una siesta de menos de 3 horas', () => {
  expect(
    dayWith({ nightHr: { '2026-12-09': beats(NIGHT.startDate, 10, Array(11).fill(55)) } }).resting_hr,
  ).toBeUndefined();
  expect(dayWith({ nightHr: { '2026-12-09': beats(NIGHT.startDate, 10, Array(12).fill(55)) } }).resting_hr).toBe(55);
  // Una siesta ni siquiera cuenta como noche: sin más datos, ese día no se manda.
  const nap = s({ startDate: '2026-12-09T20:00:00Z', endDate: '2026-12-09T22:59:00Z' });
  expect(dayWith({ sleep: [nap], nightHr: { '2026-12-09': beats(nap.startDate, 5, Array(30).fill(55)) } })).toBeNull();
});

/** Noche de 7 h que terminó hace una hora, con FC cada 10 min; `over` cambia lo que responde un tipo de dato. */
function mockNight(over: Record<string, () => any[]> = {}) {
  const end = Date.now() - 3_600_000,
    start = end - 7 * 3_600_000;
  const night = { startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString() };
  const byType: Record<string, () => any[]> = {
    sleep: () => [s(night)],
    heartRate: () => beats(night.startDate, 10, Array(42).fill(52)),
    ...over,
  };
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ALL });
  Health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: byType[dataType]?.() ?? [],
  }));
  apiFetch.mockImplementation(async () => new Response('{}', { status: 200 }));
  return night;
}
const sentBodies = () => apiFetch.mock.calls.map(([, o]) => JSON.parse(o.body));
const hrReads = () => Health.readSamples.mock.calls.map(([o]) => o).filter((o) => o.dataType === 'heartRate');
const backfillDone = () => {
  localStorage.setItem('hc_backfilled', '1');
  localStorage.setItem('hc_backfilled_rhr', '1');
  localStorage.setItem('hc_backfilled_types', '["calories","oxygenSaturation"]');
  localStorage.setItem('hc_last_sync', String(Date.now()));
};

it('hcSync lee la FC de la noche y manda la FC en reposo estimada', async () => {
  backfillDone();
  const night = mockNight();
  expect((await hcSync(TZ)).error).toBeNull();
  expect(sentBodies().find((b) => b.sleep)?.resting_hr).toBe(52);
  expect(hrReads()).toEqual([expect.objectContaining({ startDate: night.startDate, endDate: night.endDate })]);
});

it('hcSync no lee la FC de la noche si el reloj ya dio la FC en reposo o falta el permiso', async () => {
  backfillDone();
  const night = mockNight({
    restingHeartRate: () => [{ startDate: night.endDate, endDate: night.endDate, value: 60 }],
  });
  await hcSync(TZ);
  expect(hrReads()).toHaveLength(0);
  mockNight();
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: ALL.filter((t) => t !== 'heartRate') });
  await hcSync(TZ);
  expect(hrReads()).toHaveLength(0);
});

it('si falla la FC de la noche se sube el resto y el historial queda pendiente de estimar', async () => {
  mockNight({
    heartRate: () => {
      throw new Error('rate limited');
    },
  });
  expect(await hcSync(TZ)).toMatchObject({ days: 1, error: null });
  expect(sentBodies()[0].resting_hr).toBeUndefined();
  expect(localStorage.getItem('hc_backfilled')).toBe('1');
  expect(localStorage.getItem('hc_backfilled_rhr')).toBeNull();
});

it('quien ya tenía el historial lo vuelve a leer una vez para estimar la FC en reposo', async () => {
  backfillDone();
  localStorage.removeItem('hc_backfilled_rhr');
  mockNight();
  const oldestSleep = () =>
    Math.min(
      ...Health.readSamples.mock.calls
        .map(([o]) => o)
        .filter((o) => o.dataType === 'sleep')
        .map((o) => Date.parse(o.startDate)),
    );
  await hcSync(TZ);
  expect(Date.now() - oldestSleep()).toBeGreaterThan(85 * 86_400_000);
  Health.readSamples.mockClear();
  await hcSync(TZ);
  expect(Date.now() - oldestSleep()).toBeLessThan(8 * 86_400_000);
});

const androidApp = (oxygenDeclared?: boolean) => {
  isNativePlatform.mockReturnValue(true);
  getPlatform.mockReturnValue('android');
  bgStatus.mockResolvedValue({
    available: true,
    enabled: false,
    granted: false,
    ...(oxygenDeclared == null ? {} : { oxygenDeclared }),
  });
};
const OXY = [...ALL, 'oxygenSaturation'];

it('un APK que no declara SpO₂ no la pide, no la lee ni la da por faltante', async () => {
  backfillDone();
  mockNight();
  androidApp();
  expect((await hcSync(TZ)).missingPermission).toEqual([]);
  expect(Health.checkAuthorization.mock.calls.every(([o]) => !o.read.includes('oxygenSaturation'))).toBe(true);
  expect(Health.readSamples.mock.calls.some(([o]) => o.dataType === 'oxygenSaturation')).toBe(false);
});

it('hcSync manda SpO₂ de la noche y kcal activas del día', async () => {
  backfillDone();
  const night = mockNight({
    oxygenSaturation: () => [{ startDate: night.startDate, endDate: night.startDate, value: 96 }],
  });
  androidApp(true);
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: OXY });
  const at = new Date().toISOString();
  Health.queryAggregated.mockImplementation(async ({ dataType }: { dataType: string }) => ({
    samples: dataType === 'calories' ? [{ startDate: at, endDate: at, value: 420.4 }] : [],
  }));
  expect((await hcSync(TZ)).error).toBeNull();
  expect(sentBodies().find((b) => b.sleep)?.spo2_pct).toBe(96);
  expect(sentBodies().find((b) => b.active_kcal != null)?.active_kcal).toBe(420);
});

it('si fallan SpO₂ y kcal activas, el resto se sincroniza', async () => {
  backfillDone();
  mockNight({
    oxygenSaturation: () => {
      throw new Error('x');
    },
  });
  androidApp(true);
  Health.checkAuthorization.mockResolvedValue({ readAuthorized: OXY });
  Health.queryAggregated.mockRejectedValue(new Error('x'));
  expect(await hcSync(TZ)).toMatchObject({ days: 1, error: null });
});

it('al conceder un dato nuevo lee su historial una sola vez', async () => {
  backfillDone();
  localStorage.removeItem('hc_backfilled_types');
  mockNight();
  const span = () =>
    Date.now() -
    Math.min(
      ...Health.queryAggregated.mock.calls
        .map(([o]) => o)
        .filter((o) => o.dataType === 'calories')
        .map((o) => Date.parse(o.startDate)),
    );
  await hcSync(TZ);
  expect(span()).toBeGreaterThan(85 * 86_400_000);
  Health.queryAggregated.mockClear();
  await hcSync(TZ);
  expect(span()).toBeLessThan(9 * 86_400_000);
});
