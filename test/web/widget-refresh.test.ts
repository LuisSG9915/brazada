import { beforeEach, describe, expect, it, vi } from 'vitest';

const { update, state } = vi.hoisted(() => ({
  update: vi.fn(async (_o: { payload: string }) => undefined),
  state: { today: '2026-12-18' },
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => ({ update, clear: async () => undefined }),
}));
vi.mock('../../src/web/today', () => ({ todayLocal: () => state.today, getUserTz: () => 'America/Mexico_City' }));
vi.mock('../../src/web/day-local', () => ({
  localDay: async () => ({ day: { water_ml: 1500, remaining: { kcal: 400, protein_g: 20 } }, hasData: true }),
}));
vi.mock('../../src/web/streak', () => ({ localStreak: async () => 4 }));

import { refreshWidgetFromLocal } from '../../src/web/widget-refresh';
import { lastWidgetPayload, LAST_KEY } from '../../src/web/widget';

const seed = (over: object = {}) =>
  localStorage.setItem(
    LAST_KEY,
    JSON.stringify({
      date: '2026-12-18',
      tz: 'America/Mexico_City',
      kcal_remaining: 900,
      protein_remaining_g: 80,
      water_ml: 250,
      water_target_ml: 3000,
      streak: 1,
      level: 3,
      energy: 70,
      energy_level: 'normal',
      kcal_target: 2200,
      protein_target_g: 140,
      mood: 'strong',
      gear: ['headband'],
      gentle: false,
      updated_at: 'x',
      ...over,
    }),
  );

beforeEach(() => {
  localStorage.clear();
  update.mockClear();
  state.today = '2026-12-18';
});

describe('refreshWidgetFromLocal', () => {
  it('actualiza cifras desde lo local y conserva ánimo, energía y accesorios', async () => {
    seed();
    await refreshWidgetFromLocal();
    const sent = JSON.parse(update.mock.calls[0][0].payload);
    expect(sent).toMatchObject({
      kcal_remaining: 400,
      protein_remaining_g: 20,
      water_ml: 1500,
      streak: 4,
      mood: 'strong',
      energy: 70,
      level: 3,
      gear: ['headband'],
    });
    expect(lastWidgetPayload()?.water_ml).toBe(1500);
  });
  it('si el último payload es de otro día no manda nada', async () => {
    seed({ date: '2026-12-17' });
    await refreshWidgetFromLocal();
    expect(update).not.toHaveBeenCalled();
  });
  it('sin payload previo no hace nada', async () => {
    await refreshWidgetFromLocal();
    expect(update).not.toHaveBeenCalled();
  });
});
