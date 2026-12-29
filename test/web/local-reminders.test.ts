import { beforeEach, describe, expect, it, vi } from 'vitest';

const { schedule, cancel, state } = vi.hoisted(() => ({
  schedule: vi.fn(async (_o?: unknown) => ({ notifications: [] })),
  cancel: vi.fn(async (_o?: unknown) => undefined),
  state: {
    meals: [] as { slot: string; deleted_at?: string }[],
    wellness: undefined as Record<string, unknown> | undefined,
    meds: [] as Record<string, unknown>[],
  },
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
    getPending: async () => ({ notifications: [{ id: 9011 }, { id: 5 }, { id: 9101 }] }),
    schedule,
    cancel,
    addListener: async () => ({ remove: async () => undefined }),
  },
}));
vi.mock('../../src/web/db/local', () => ({
  localDb: {
    table: () => ({
      get: async () => state.wellness,
      toArray: async () => state.meds,
      where: () => ({ equals: () => ({ toArray: async () => state.meals }) }),
    }),
  },
}));

import { markWeekReviewSeen } from '../../src/web/week-review-seen';

let mod: typeof import('../../src/web/local-reminders');
const saveLocalReminders = (c: Parameters<typeof mod.saveLocalReminders>[0]) => mod.saveLocalReminders(c);
const refreshLocalReminders = () => mod.refreshLocalReminders();
const refreshMedReminders = () => mod.refreshMedReminders();
const setMedRemindersOn = (on: boolean) => mod.setMedRemindersOn(on);
const getLocalReminders = () => mod.getLocalReminders();
type N = {
  id: number;
  body: string;
  schedule: { on?: { weekday?: number; hour: number; minute: number; second: number }; at?: Date };
  extra: { url: string };
};
const scheduled = (call = 0) => (schedule.mock.calls as unknown as [{ notifications: N[] }][])[call][0].notifications;

beforeEach(async () => {
  vi.resetModules();
  mod = await import('../../src/web/local-reminders');
  localStorage.clear();
  schedule.mockClear();
  cancel.mockClear();
  state.meals = [];
  state.wellness = undefined;
  state.meds = [];
  vi.useRealTimers();
});

describe('recordatorios locales', () => {
  it('cancela solo ids propios y programa un aviso diario sin caducidad por franja', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    await saveLocalReminders({
      on: true,
      desayuno: '11:00',
      comida: '16:00',
      cena: null,
      checkin: null,
      cierre: null,
      entreno: null,
      revision: null,
    });
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: 9011 }] });
    expect(scheduled().map((n) => n.schedule.on)).toEqual([
      { hour: 11, minute: 0, second: 0 },
      { hour: 16, minute: 0, second: 0 },
    ]);
  });
  it('omite solo hoy la franja ya registrada: quedan los otros 6 días y este mismo día en 4 semanas', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.meals = [{ slot: 'desayuno' }];
    await saveLocalReminders({
      on: true,
      desayuno: '11:00',
      comida: null,
      cena: null,
      checkin: null,
      cierre: null,
      entreno: null,
      revision: null,
    });
    const n = scheduled(); // 18 dic 2026 es viernes (6 en Android)
    expect(n.flatMap((x) => x.schedule.on?.weekday ?? []).sort()).toEqual([1, 2, 3, 4, 5, 7]);
    expect(n.flatMap((x) => x.schedule.at ?? []).map((d) => [d.getMonth(), d.getDate(), d.getHours()])).toEqual([
      [11, 25, 11],
      [0, 1, 11],
      [0, 8, 11],
      [0, 15, 11],
    ]);
    expect(new Set(n.map((x) => x.id)).size).toBe(10);
  });
  it('apagado no programa nada', async () => {
    await saveLocalReminders({
      on: false,
      desayuno: '11:00',
      comida: null,
      cena: null,
      checkin: null,
      cierre: null,
      entreno: null,
      revision: null,
    });
    await refreshLocalReminders();
    expect(schedule).not.toHaveBeenCalled();
    expect(getLocalReminders().on).toBe(false);
  });
  it('check-in y cierre: ids propios, destino correcto y se apagan solos si están en null', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    await saveLocalReminders({
      on: true,
      desayuno: null,
      comida: null,
      cena: null,
      checkin: '08:30',
      cierre: '21:00',
      entreno: null,
      revision: null,
    });
    const calls = schedule.mock.calls as unknown as [{ notifications: { id: number; extra: { url: string } }[] }][];
    const n = calls[0][0].notifications;
    expect(n).toHaveLength(2);
    expect(n.filter((x) => x.extra.url === '/checkin')).toHaveLength(1);
    expect(n.filter((x) => x.extra.url === '/cerrar-dia')).toHaveLength(1);
    expect(n.every((x) => x.id >= 9000 && x.id < 9100)).toBe(true);
    expect(new Set(n.map((x) => x.id)).size).toBe(2);
  });
  it('hoy no avisa el check-in si ya se hizo', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.wellness = { sleep_quality: 3, fatigue: 3 };
    await saveLocalReminders({
      on: true,
      desayuno: null,
      comida: null,
      cena: null,
      checkin: '08:30',
      cierre: null,
      entreno: null,
      revision: null,
    });
    expect(scheduled().some((x) => x.schedule.on && !x.schedule.on.weekday)).toBe(false);
    expect(scheduled()).toHaveLength(10);
  });
  it('config guardada antes de existir check-in/cierre los deja apagados', () => {
    localStorage.setItem(
      'brazada.local_reminders',
      JSON.stringify({ on: true, desayuno: '11:00', comida: null, cena: null }),
    );
    const c = getLocalReminders();
    expect(c.checkin).toBeNull();
    expect(c.cierre).toBeNull();
  });
  it('modo suave: el cierre del día es un aviso neutro hacia /', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    localStorage.setItem('brazada.gentle_mode', '1');
    await saveLocalReminders({
      on: true,
      desayuno: null,
      comida: null,
      cena: null,
      checkin: null,
      cierre: '21:00',
      entreno: null,
      revision: null,
    });
    const calls = schedule.mock.calls as unknown as [{ notifications: { extra: { url: string } }[] }][];
    expect(calls[0][0].notifications.every((x) => x.extra.url === '/')).toBe(true);
  });
  it('tomas: apagado por defecto no programa; encendido programa por medicamento con hora, sin nombre en el texto', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.meds = [
      { id: 'm1', name: 'Metformina', time_hhmm: '08:00', status: 'activo' },
      { id: 'm2', name: 'Sin hora', status: 'activo' },
      { id: 'm3', name: 'Archivado', time_hhmm: '09:00', status: 'archivado' },
    ];
    await refreshMedReminders();
    expect(schedule).not.toHaveBeenCalled();
    expect(await setMedRemindersOn(true)).toBe(true);
    const calls = schedule.mock.calls as unknown as [
      { notifications: { id: number; body: string; extra: { url: string } }[] },
    ][];
    const n = calls[0][0].notifications;
    expect(n).toHaveLength(1);
    expect(n.every((x) => x.id >= 9100 && x.id < 9400 && x.extra.url === '/medicamentos')).toBe(true);
    expect(n.every((x) => !x.body.includes('Metformina'))).toBe(true);
  });
  it('sin cambios no reprograma (quitaría el aviso visible); al cambiar algo sí', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.meds = [{ id: 'm1', name: 'A', time_hhmm: '08:00', status: 'activo' }];
    await setMedRemindersOn(true);
    await Promise.all([refreshMedReminders(), refreshMedReminders()]);
    expect(schedule).toHaveBeenCalledTimes(1);
    state.meds = [{ id: 'm1', name: 'A', time_hhmm: '08:00', status: 'archivado' }];
    cancel.mockClear();
    await refreshMedReminders();
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: 9101 }] });
  });
  it('al abrir la app también se reprograman las tomas', async () => {
    localStorage.setItem('brazada.med_reminders', '{"on":true}');
    state.meds = [{ id: 'm1', name: 'A', time_hhmm: '08:00', status: 'activo' }];
    const stop = mod.installReminderTapHandler(() => undefined);
    await vi.waitFor(() => expect(schedule).toHaveBeenCalled());
    expect(scheduled()[0].extra.url).toBe('/medicamentos');
    stop();
  });
  it('30 medicamentos ya tomados hoy: ids únicos y dentro del rango', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.meds = Array.from({ length: 30 }, (_, i) => ({
      id: `m${i}`,
      name: `M${i}`,
      time_hhmm: '08:00',
      status: 'activo',
    }));
    state.meals = state.meds.map((m) => ({ medication_id: m.id })) as never;
    await setMedRemindersOn(true);
    const ids = scheduled().map((n) => n.id);
    expect(new Set(ids).size).toBe(300);
    expect(Math.min(...ids) >= 9100 && Math.max(...ids) < 9400).toBe(true);
  });
  it('cerrar sesión apaga y cancela comidas y tomas', async () => {
    localStorage.setItem('brazada.med_reminders', '{"on":true}');
    await mod.cancelLocalReminders();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(schedule).not.toHaveBeenCalled();
    expect(mod.getMedRemindersOn()).toBe(false);
  });
});

it('entreno: solo los próximos días con entreno, sueltos y con ids propios; hoy no si ya entrenó', async () => {
  vi.doMock('../../src/web/db/programs', () => ({
    localTrainings: async (dates: string[]) =>
      dates.map((_, i) =>
        i % 2 === 0 ? { kind: 'program', program: 'cero_a_5k', progress: { next: 1, total: 27 }, done: false } : null,
      ),
  }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
  const cfg = {
    on: true,
    desayuno: null,
    comida: null,
    cena: null,
    checkin: null,
    cierre: null,
    entreno: '18:00',
    revision: null,
  };
  await saveLocalReminders(cfg);
  const first = scheduled();
  expect(first).toHaveLength(9);
  expect(first.map((n) => n.schedule.at!.getDate()).slice(0, 3)).toEqual([18, 20, 22]);
  expect(first[0]!.extra.url).toBe('/plan');
  expect(new Set(first.map((n) => n.id)).size).toBe(9);
  expect(first.every((n) => n.id > 9000 && n.id < 9099)).toBe(true);
  schedule.mockClear();
  state.meals = [{ slot: 'x' }]; // el mock devuelve esta fila también para `workout`
  await saveLocalReminders(cfg);
  expect(scheduled()[0]!.schedule.at!.getDate()).toBe(20);
  vi.doUnmock('../../src/web/db/programs');
});

describe('revisión del domingo', () => {
  const OFF = { desayuno: null, comida: null, cena: null, checkin: null, cierre: null, entreno: null };
  const sunday = { on: true, ...OFF, revision: '20:00' };
  const at = async (day: number, hour: number) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, day, hour, 0));
    await saveLocalReminders(sunday);
    return scheduled().map((n) => n.schedule.at!);
  };
  const days = (...list: number[]) => list.map((d) => new Date(2027, 0, d, 20, 0));

  it('avisa los próximos 4 domingos a la hora elegida y abre la revisión', async () => {
    expect(await at(6, 12)).toEqual(days(10, 17, 24, 31));
    expect(scheduled().map((n) => n.id)).toEqual([9006, 9016, 9026, 9036]);
    expect(scheduled()[0]).toMatchObject({
      body: 'Tu semana está lista para revisar.',
      extra: { url: '/revision' },
    });
  });

  it('el mismo domingo avisa si falta la hora y no la ha abierto', async () => {
    expect((await at(10, 19))[0]).toEqual(days(10)[0]);
  });

  it('si ya la abrió, o ya pasó la hora, el siguiente es el otro domingo', async () => {
    markWeekReviewSeen('2027-01-10');
    expect((await at(10, 19))[0]).toEqual(days(17)[0]);
    localStorage.clear();
    schedule.mockClear();
    vi.resetModules();
    mod = await import('../../src/web/local-reminders');
    expect((await at(10, 21))[0]).toEqual(days(17)[0]);
  });

  it('en modo suave, el aviso neutro', async () => {
    localStorage.setItem('brazada.gentle_mode', '1');
    await at(6, 12);
    expect(scheduled()[0]).toMatchObject({
      body: '¿Cómo vas hoy? Toca para abrir tu espacio.',
      extra: { url: '/' },
    });
  });

  it('quien ya tenía recordatorios la recibe apagada', async () => {
    localStorage.setItem('brazada.local_reminders', JSON.stringify({ on: true, desayuno: '11:00' }));
    expect(getLocalReminders().revision).toBeNull();
    await refreshLocalReminders();
    expect(scheduled()).toHaveLength(1);
  });

  it('con todo encendido ningún id se repite ni es el de prueba', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 10, 23, 50));
    state.meals = [{ slot: 'desayuno' }, { slot: 'comida' }, { slot: 'cena' }];
    state.wellness = { sleep_quality: 3, fatigue: 2 };
    await saveLocalReminders({
      ...sunday,
      desayuno: '08:00',
      comida: '14:00',
      cena: '20:00',
      checkin: '07:00',
      cierre: '21:00',
      entreno: '18:00',
    });
    const ids = scheduled().map((n) => n.id);
    expect(ids).toContain(9006);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(9099);
  });
});
