import { beforeEach, describe, expect, it, vi } from 'vitest';

const { schedule, cancel, state } = vi.hoisted(() => ({
  schedule: vi.fn(async (_o?: unknown) => ({ notifications: [] })),
  cancel: vi.fn(async (_o?: unknown) => undefined),
  state: { meals: [] as { slot: string; deleted_at?: string }[] },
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
  localDb: { table: () => ({ where: () => ({ equals: () => ({ toArray: async () => state.meals }) }) }) },
}));

import { getLocalReminders, refreshLocalReminders, saveLocalReminders } from '../../src/web/local-reminders';

beforeEach(() => { localStorage.clear(); schedule.mockClear(); cancel.mockClear(); state.meals = []; vi.useRealTimers(); });

describe('recordatorios locales', () => {
  it('cancela solo ids propios y programa 3 días por franja', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    await saveLocalReminders({ on: true, desayuno: '11:00', comida: '16:00', cena: null });
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: 9011 }] });
    const calls = schedule.mock.calls as unknown as [{ notifications: { id: number }[] }][];
    expect(calls[0][0].notifications).toHaveLength(6);
  });
  it('omite hoy la franja ya registrada', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 18, 6, 0));
    state.meals = [{ slot: 'desayuno' }];
    await saveLocalReminders({ on: true, desayuno: '11:00', comida: null, cena: null });
    const calls = schedule.mock.calls as unknown as [{ notifications: { id: number }[] }][];
    expect(calls[0][0].notifications.map((n) => n.id)).toEqual([9011, 9021]);
  });
  it('apagado no programa nada', async () => {
    await saveLocalReminders({ on: false, desayuno: '11:00', comida: null, cena: null });
    await refreshLocalReminders();
    expect(schedule).not.toHaveBeenCalled();
    expect(getLocalReminders().on).toBe(false);
  });
});
