import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../../src/shared/dates';
import { defaultTrainingProfile, type DayActivity, type DayPlanEntry } from '../../src/shared/training-profile';
import type { WeekAdjustment } from '../../src/shared/week-plan';

const server = vi.hoisted(() => ({ profile: null as any, puts: [] as any[], failGet: false, failPut: false }));
vi.mock('../../src/web/api', () => ({
  apiFetch: vi.fn(),
  apiJson: async (path: string, init?: RequestInit) => {
    if (path !== '/api/training-profile') return {};
    if (!init?.method) {
      if (server.failGet) throw new TypeError('sin red');
      return structuredClone(server.profile);
    }
    if (server.failPut) throw new TypeError('sin red');
    const body = JSON.parse(String(init.body));
    server.puts.push(body);
    server.profile = { ...server.profile, ...body, updated_at: 'y' };
    return structuredClone(server.profile);
  },
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/local-context', () => ({
  loadLocalContext: async () => ({ readiness: { pain: [] }, constraints_before_today: { volume_factor: 1 } }),
}));
const reminders = vi.hoisted(() => ({ refresh: vi.fn(async () => {}), save: vi.fn() }));
vi.mock('../../src/web/local-reminders', async (orig) => ({
  ...(await orig<any>()),
  refreshLocalReminders: reminders.refresh,
  saveLocalReminders: reminders.save,
}));

import { localDb } from '../../src/web/db/local';
import {
  WEEK_PLANS_KEY,
  adjustmentDismissed,
  applyAdjustment,
  dismissAdjustment,
  loadWeekCheck,
  rememberWeekPlans,
} from '../../src/web/db/week-plan';

const SUNDAY = '2027-01-17';
const e = (activity: DayActivity, minutes = 60): DayPlanEntry => ({ activity, minutes, coach: false });
const REST = e('descanso');
const WEEK = [e('gimnasio'), REST, e('natacion'), REST, e('gimnasio'), e('carrera', 30), REST];
const MOVE: WeekAdjustment = { kind: 'mover', from: 2, to: 3, entry: e('natacion') };
const MOVED = WEEK.with(2, REST).with(3, e('natacion'));
const apply = (a = MOVE) => applyAdjustment(WEEK, a, SUNDAY);
const undoOf = (r: Awaited<ReturnType<typeof applyAdjustment>>) => {
  if (!r.ok) throw new Error(r.reason);
  return r.undo;
};

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  Object.assign(server, { puts: [], failGet: false, failPut: false });
  server.profile = {
    ...defaultTrainingProfile(),
    activities: ['gimnasio', 'natacion', 'carrera'],
    equipment: { natacion: ['aletas'], gimnasio: ['barra'], casa: ['ligas'] },
    week: structuredClone(WEEK),
    onboarding_state: 'done',
    updated_at: 'x',
  };
  localStorage.setItem('brazada.training_profile', JSON.stringify(server.profile));
  reminders.refresh.mockClear();
  reminders.save.mockClear();
});

describe('aplicar', () => {
  it('guarda una vez, solo cambia esos días y conserva el resto del perfil', async () => {
    expect((await apply()).ok).toBe(true);
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0]).toMatchObject({
      week: MOVED,
      activities: ['gimnasio', 'natacion', 'carrera'],
      equipment: { natacion: ['aletas'], gimnasio: ['barra'], casa: ['ligas'] },
      onboarding_state: 'done',
    });
  });

  it('si esos días cambiaron en otro teléfono no pisa nada', async () => {
    server.profile.week[3] = e('bici');
    expect(await apply()).toEqual({ ok: false, reason: 'cambio' });
    expect(server.puts).toEqual([]);
  });

  it('un cambio en otro día se conserva', async () => {
    server.profile.week[0] = e('gimnasio', 90);
    expect((await apply()).ok).toBe(true);
    expect(server.profile.week).toEqual(MOVED.with(0, e('gimnasio', 90)));
  });

  it('sin red, al leer o al guardar, lo dice y no cambia nada', async () => {
    server.failGet = true;
    expect(await apply()).toEqual({ ok: false, reason: 'sin_red' });
    server.failGet = false;
    server.failPut = true;
    expect(await apply()).toEqual({ ok: false, reason: 'sin_red' });
    expect(server.profile.week).toEqual(WEEK);
    expect(reminders.refresh).not.toHaveBeenCalled();
  });
});

describe('deshacer', () => {
  it('devuelve solo esos días', async () => {
    const undo = undoOf(await apply());
    server.profile.week[0] = e('gimnasio', 90);
    expect(await undo()).toBe('ok');
    expect(server.profile.week).toEqual(WEEK.with(0, e('gimnasio', 90)));
  });

  it('si después cambiaron en otro teléfono no pisa nada', async () => {
    const undo = undoOf(await apply());
    server.profile.week[2] = e('bici');
    expect(await undo()).toBe('cambio');
    expect(server.puts).toHaveLength(1);
  });

  it('sin red se puede reintentar', async () => {
    const undo = undoOf(await apply());
    server.failGet = true;
    expect(await undo()).toBe('sin_red');
    server.failGet = false;
    expect(await undo()).toBe('ok');
    expect(server.profile.week).toEqual(WEEK);
  });
});

it('los recordatorios se reprograman sin tocar su configuración, ni claves que esta versión no conoce', async () => {
  const config = '{"on":true,"desayuno":"11:00","entreno":"18:00","revision":"20:00","futura":"x"}';
  localStorage.setItem('brazada.local_reminders', config);
  const undo = undoOf(await apply());
  expect(reminders.refresh).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('brazada.local_reminders')).toBe(config);
  await undo();
  expect(reminders.refresh).toHaveBeenCalledTimes(2);
  expect(localStorage.getItem('brazada.local_reminders')).toBe(config);
  expect(reminders.save).not.toHaveBeenCalled();
});

it('aplicar el domingo no cambia lo que tocaba en la semana, y ya no se vuelve a proponer', async () => {
  let n = 0;
  for (const monday of ['2027-01-04', '2027-01-11']) {
    await rememberWeekPlans(monday);
    for (const [d, activity] of [
      [0, 'fuerza'],
      [3, 'natacion'],
      [4, 'fuerza'],
      [5, 'carrera'],
    ] as const)
      await localDb.table('workout').put({
        id: `w${++n}`,
        local_date: addDays(monday, d),
        kind: 'sport',
        activity,
        duration_min: 45,
        rpe: 5,
        source: 'manual',
      });
  }
  const before = await loadWeekCheck(SUNDAY);
  expect(before.adjustment).toEqual(MOVE);
  const saved = async () => ((await localDb.meta.get(WEEK_PLANS_KEY))!.value ?? {}) as Record<string, DayPlanEntry>;
  const past = Array.from({ length: 6 }, (_, i) => addDays('2027-01-11', i));
  const was = await saved();
  await apply();
  const is = await saved();
  for (const d of past) expect(is[d]).toEqual(was[d]!);
  expect(is['2027-01-21']).toEqual(e('natacion'));
  const after = await loadWeekCheck(SUNDAY);
  expect(after.view).toEqual(before.view);
  expect(after.adjustment).toBeNull();
  expect((await loadWeekCheck('2027-01-18')).adjustment).toBeNull();
});

it('«Ahora no» oculta solo esa semana', () => {
  dismissAdjustment('2027-01-11');
  expect(adjustmentDismissed('2027-01-11')).toBe(true);
  expect(adjustmentDismissed('2027-01-18')).toBe(false);
});
