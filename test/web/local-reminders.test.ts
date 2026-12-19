import { beforeEach, describe, expect, it, vi } from 'vitest';

const { schedule, cancel, state } = vi.hoisted(() => ({
  schedule: vi.fn(async (_o?: unknown) => ({ notifications: [] })),
  cancel: vi.fn(async (_o?: unknown) => undefined),
  state: { meals: [] as { slot: string; deleted_at?: string }[], wellness: undefined as Record<string, unknown> | undefined, meds: [] as Record<string, unknown>[] },
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
    getPending: async () => ({ notifications: [{ id: 9011 }, { id: 5 }] }),
    schedule, cancel, addListener: async () => ({ remove: async () => undefined }),
  },
}));
vi.mock('../../src/web/db/local', () => ({
  localDb: { table: () => ({ get: async () => state.wellness, toArray: async () => state.meds, where: () => ({ equals: () => ({ toArray: async () => state.meals }) }) }) },
}));

import { getLocalReminders, refreshLocalReminders, saveLocalReminders, refreshMedReminders, setMedRemindersOn } from '../../src/web/local-reminders';

beforeEach(() => { localStorage.clear(); schedule.mockClear(); cancel.mockClear(); state.meals = []; state.wellness = undefined; state.meds = []; vi.useRealTimers(); });

describe('recordatorios locales', () => {
  it('cancela solo ids propios y programa 3 días por franja', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    await saveLocalReminders({ on: true, desayuno: '11:00', comida: '16:00', cena: null, checkin: null, cierre: null });
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: 9011 }] });
    const calls = schedule.mock.calls as unknown as [{ notifications: { id: number }[] }][];
    expect(calls[0][0].notifications).toHaveLength(6);
  });
  it('omite hoy la franja ya registrada', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.meals = [{ slot: 'desayuno' }];
    await saveLocalReminders({ on: true, desayuno: '11:00', comida: null, cena: null, checkin: null, cierre: null });
    const calls = schedule.mock.calls as unknown as [{ notifications: { id: number }[] }][];
    expect(calls[0][0].notifications.map((n) => n.id)).toEqual([9011, 9021]);
  });
  it('apagado no programa nada', async () => {
    await saveLocalReminders({ on: false, desayuno: '11:00', comida: null, cena: null, checkin: null, cierre: null });
    await refreshLocalReminders();
    expect(schedule).not.toHaveBeenCalled();
    expect(getLocalReminders().on).toBe(false);
  });
  it('check-in y cierre: ids propios, destino correcto y se apagan solos si están en null', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    await saveLocalReminders({ on: true, desayuno: null, comida: null, cena: null, checkin: '08:30', cierre: '21:00' });
    const calls = schedule.mock.calls as unknown as [{ notifications: { id: number; extra: { url: string } }[] }][];
    const n = calls[0][0].notifications;
    expect(n).toHaveLength(6);
    expect(n.filter((x) => x.extra.url === '/checkin')).toHaveLength(3);
    expect(n.filter((x) => x.extra.url === '/cerrar-dia')).toHaveLength(3);
    expect(n.every((x) => x.id >= 9000 && x.id < 9100)).toBe(true);
    expect(new Set(n.map((x) => x.id)).size).toBe(6);
  });
  it('hoy no avisa el check-in si ya se hizo', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.wellness = { sleep_quality: 3, fatigue: 3 };
    await saveLocalReminders({ on: true, desayuno: null, comida: null, cena: null, checkin: '08:30', cierre: null });
    const calls = schedule.mock.calls as unknown as [{ notifications: unknown[] }][];
    expect(calls[0][0].notifications).toHaveLength(2);
  });
  it('config guardada antes de existir check-in/cierre los deja apagados', () => {
    localStorage.setItem('brazada.local_reminders', JSON.stringify({ on: true, desayuno: '11:00', comida: null, cena: null }));
    const c = getLocalReminders();
    expect(c.checkin).toBeNull();
    expect(c.cierre).toBeNull();
  });
  it('modo suave: el cierre del día es un aviso neutro hacia /', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    localStorage.setItem('brazada.gentle_mode', '1');
    await saveLocalReminders({ on: true, desayuno: null, comida: null, cena: null, checkin: null, cierre: '21:00' });
    const calls = schedule.mock.calls as unknown as [{ notifications: { extra: { url: string } }[] }][];
    expect(calls[0][0].notifications.every((x) => x.extra.url === '/')).toBe(true);
  });
  it('tomas: apagado por defecto no programa; encendido programa por medicamento con hora, sin nombre en el texto', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.meds = [
      { id: 'm1', name: 'Metformina', time_hhmm: '08:00', status: 'activo' },
      { id: 'm2', name: 'Sin hora', status: 'activo' },
      { id: 'm3', name: 'Archivado', time_hhmm: '09:00', status: 'archivado' },
    ];
    await refreshMedReminders();
    expect(schedule).not.toHaveBeenCalled();
    expect(await setMedRemindersOn(true)).toBe(true);
    const calls = schedule.mock.calls as unknown as [{ notifications: { id: number; body: string; extra: { url: string } }[] }][];
    const n = calls[0][0].notifications;
    expect(n).toHaveLength(3);
    expect(n.every((x) => x.id >= 9100 && x.id < 9400 && x.extra.url === '/medicamentos')).toBe(true);
    expect(n.every((x) => !x.body.includes('Metformina'))).toBe(true);
  });
});
