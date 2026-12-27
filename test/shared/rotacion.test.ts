import { describe, expect, it } from 'vitest';
import type { GymSession } from '../../src/shared/gym-progression';
import { homeCatalog } from '../../src/shared/home-catalog';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import { recentLoad } from '../../src/shared/recent-load';
import { buildDeterministicSuggestion, type SuggestPrefs } from '../../src/shared/workout-templates';
import { seededCatalog } from '../helpers/catalog';
import { homeGear, pairs } from '../helpers/gear';
import { daysFrom, logWorkout } from '../helpers/weeks';

const catalog = seededCatalog();
const state = (pain: [string, number][] = [], sleep_h = 8) =>
  deriveReadinessAndConstraints({
    date: '2026-12-01',
    workouts28d: [],
    yesterdayGymMuscles: [],
    wellness: { sleep_h, pain_regions: JSON.stringify(pain.map(([region, level]) => ({ region, level }))) } as never,
  });
const build = (
  date: string,
  sessions: Map<string, GymSession[]>,
  o: { prefs?: Partial<SuggestPrefs>; s?: ReturnType<typeof state>; home?: any; cat?: typeof catalog } = {},
) =>
  buildDeterministicSuggestion({
    date,
    ...(o.s ?? state()),
    prefs: { mode: 'gym', duration_min: 45, goal: 'mantener', ...o.prefs },
    poolLengthM: 25,
    catalog: o.cat ?? catalog,
    ...(o.home ? { home: o.home } : {}),
    recent: recentLoad(sessions, catalog, date),
  });
const simulate = (o: Parameters<typeof build>[2], step: number, n: number) => {
  const sessions = new Map<string, GymSession[]>();
  return daysFrom('2026-12-01', n, step).map((d) => {
    const w = build(d, sessions, o);
    logWorkout(sessions, w, d);
    return w.template_id;
  });
};
const repeats = (ids: string[]) => ids.filter((id, i) => i > 0 && id === ids[i - 1]).length;

describe('rutinas sin IA', () => {
  it('gimnasio, tres semanas: no repite la anterior y pasa por todo el cuerpo', () => {
    const ids = simulate({}, 2, 11);
    expect(repeats(ids)).toBe(0);
    expect(new Set(ids)).toEqual(
      new Set(['gym_fullbody_nadador', 'gym_pierna_potencia', 'gym_traccion_espalda', 'gym_empuje_tren_sup']),
    );
  });

  it('casa con mancuernas, tres semanas: al menos tres distintas y ninguna repetida seguida', () => {
    const gear = homeGear({ dumbbells: pairs([5, 2], [8, 2], [12, 2]) });
    const starting = {
      date: '2026-12-01',
      sessions: new Map(),
      lifts: [],
      bodyKg: 75,
      sex: 'male',
      beginner: false,
      reduce: {},
    } as any;
    const cat = homeCatalog(catalog, { gear, starting, goal: 'mantener', minRir: 1 });
    const ids = simulate({ prefs: { mode: 'casa', allowedPlaces: gear.places }, cat, home: { catalog, gear } }, 2, 11);
    expect(repeats(ids)).toBe(0);
    expect(new Set(ids).size).toBeGreaterThanOrEqual(3);
  });

  it.each(['casa', 'ligas'] as const)('sin semana configurada y eligiendo «%s», tampoco repite', (place) => {
    const ids = simulate({ prefs: { place } }, 2, 8);
    expect(repeats(ids)).toBe(0);
  });

  it('trabaja lo que lleva más tiempo sin entrenarse', () => {
    const sessions = new Map<string, GymSession[]>();
    const three = (date: string) => [
      { date, sets: Array.from({ length: 4 }, () => ({ reps: 10, weight_kg: 40, rir: 2 })) },
    ];
    sessions.set('ex_sentadilla', three('2026-12-09'));
    sessions.set('ex_peso_muerto_rumano', three('2026-12-09'));
    sessions.set('ex_press_banca', three('2026-12-08'));
    expect(build('2026-12-10', sessions).template_id).toBe('gym_traccion_espalda');
  });

  it('lo de hoy no cuenta: la rutina no cambia después de entrenar', () => {
    const sessions = new Map<string, GymSession[]>();
    const before = build('2026-12-10', sessions);
    logWorkout(sessions, before, '2026-12-10');
    expect(build('2026-12-10', sessions).template_id).toBe(before.template_id);
  });

  it('hombro adolorido o noche mala: se queda la rutina preventiva', () => {
    for (const s of [state([['hombro_der', 5]]), state([], 5)])
      for (const d of daysFrom('2026-12-01', 5))
        expect(['gym_hombro_core', 'gym_core_movilidad']).toContain(build(d, new Map(), { s }).template_id);
  });

  it('pedir otra descarta la que se veía', () => {
    const shown = build('2026-12-10', new Map()).template_id;
    const other = build('2026-12-10', new Map(), { prefs: { exclude_template_id: shown } }).template_id;
    expect(other).not.toBe(shown);
  });
});

it('recentLoad: siete días hacia atrás, más lo reciente; la movilidad y el cuidado del hombro no suman', () => {
  const s = (date: string, n = 3) => ({
    date,
    sets: Array.from({ length: n }, () => ({ reps: 10, weight_kg: null, rir: null })),
  });
  const r = recentLoad(
    new Map([
      ['ex_remo_mancuerna', [s('2026-12-09'), s('2026-12-03'), s('2026-12-02')]],
      ['ex_lagartijas', [s('2026-12-03')]],
      ['ex_rot_externa', [s('2026-12-09')]],
      ['ex_sentadilla', [s('2026-12-10')]],
    ]),
    catalog,
    '2026-12-10',
  );
  expect(r.upperSets).toBe(9);
  expect(r.load('ex_remo_barra')).toBeGreaterThan(r.load('ex_press_banca'));
  expect(r.load('ex_press_banca')).toBeGreaterThan(0);
  expect(r.load('ex_sentadilla')).toBe(0);
  expect([...r.last].sort()).toEqual(['ex_remo_mancuerna', 'ex_rot_externa']);
});
