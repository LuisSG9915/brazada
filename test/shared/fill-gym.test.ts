import { expect, it } from 'vitest';
import { listSessions } from '../../src/shared/exercise-library';
import { fillGym } from '../../src/shared/fill-gym';
import { NEEDS, missingFor, type ResolvedGear } from '../../src/shared/home-gear';
import { homeCatalog } from '../../src/shared/home-catalog';
import type { DerivedConstraints } from '../../src/shared/readiness';
import { GYM_TEMPLATES, resolveGymTemplate } from '../../src/shared/workout-templates';
import { strengthCatalog } from '../../src/shared/combined-session';
import { seededCatalog } from '../helpers/catalog';
import { homeGear, pairs } from '../helpers/gear';

const calm: DerivedConstraints = { codes: [], labels_es: [], volume_factor: 1, rpe_max: 10, biofeedback_notes: [] };
const full = seededCatalog();
const byId = new Map(full.map((e) => [e.id, e]));
const starting = {
  date: '2026-12-23',
  lifts: [],
  bodyKg: 80,
  sex: 'M' as const,
  beginner: true,
  reduce: { hold: false, pain: false, shortSleep: false, deload: false },
};
const options = (gear: ResolvedGear, order = full) => {
  const strength = strengthCatalog(order, { pain: [] } as never, calm, true);
  const catalog = homeCatalog(strength, { gear, starting, goal: 'ganar', minRir: 1 });
  return { constraints: calm, catalog, home: { catalog: order, gear }, allowedPlaces: gear.places };
};
const mine = homeGear({ dumbbells: pairs([5, 2], [8, 2]) });

it('una sesión de ligas sin ligas no se disfraza con otros ejercicios', () => {
  const bands = GYM_TEMPLATES.find((t) => t.title.includes('ligas'))!;
  expect(resolveGymTemplate(bands, { ...options(mine), durationMin: 45, place: 'cualquiera' })).toBeNull();
});

it('en la sesión preventiva el relleno no es un press pesado', () => {
  const t = GYM_TEMPLATES.find((x) => x.id === 'gym_hombro_core')!;
  const w = resolveGymTemplate(t, { ...options(mine), durationMin: 45, place: 'cualquiera' })!;
  expect(w.gym_exercises!.filter((e) => /press de hombro/i.test(e.name))).toEqual([]);
});

it('en casa sin banco cada plantilla sale completa y se puede hacer', () => {
  const o = options(mine);
  const list = GYM_TEMPLATES.filter((t) => !t.title.includes('ligas'));
  for (const t of list) {
    const w = resolveGymTemplate(t, { ...o, durationMin: 45, place: 'cualquiera' })!;
    expect(w.gym_exercises!.length, t.id).toBeGreaterThanOrEqual(3);
    for (const e of w.gym_exercises!) {
      expect(missingFor(byId.get(e.exercise_id)!, mine), `${t.id} ${e.exercise_id}`).toEqual([]);
      expect(NEEDS[e.exercise_id]).toBeUndefined();
    }
    expect(new Set(w.gym_exercises!.map((e) => e.exercise_id)).size).toBe(w.gym_exercises!.length);
    expect(w.short_note).toBeUndefined();
  }
});

it('el orden del catálogo no cambia lo que se elige', () => {
  const ids = (order: typeof full) =>
    GYM_TEMPLATES.map((t) =>
      resolveGymTemplate(t, { ...options(mine, order), durationMin: 45, place: 'cualquiera' })?.gym_exercises!.map(
        (e) => e.exercise_id,
      ),
    );
  expect(ids([...full].reverse())).toEqual(ids(full));
});

it('dice qué falta si no queda nada de ese músculo', () => {
  const o = options(mine);
  const noChest = (e: { muscle_groups: string[] }) => e.muscle_groups[0] !== 'pecho';
  const push = GYM_TEMPLATES.find((t) => t.id === 'gym_empuje_tren_sup')!;
  const w = resolveGymTemplate(push, {
    ...o,
    catalog: o.catalog.filter(noChest),
    durationMin: 45,
    place: 'cualquiera',
  })!;
  expect(w.gym_exercises!.length).toBeGreaterThanOrEqual(3);
  expect(w.short_note).toBe('Sin banco quedan pocas opciones de pecho');
});

it('completa la respuesta de la IA hasta tres, primero con los músculos que faltan', () => {
  const o = options(mine);
  const out = fillGym({
    exercises: [],
    wanted: ['pecho', 'espalda'],
    catalog: o.catalog,
    isAllowed: () => true,
    dose: { sets: 3, reps: 10, rir: 2, rest_s: 60 },
  });
  expect(out).toHaveLength(3);
  expect(byId.get(out[0]!.exercise_id)!.muscle_groups[0]).toBe('pecho');
  expect(out[0]).toMatchObject({ sets: 3, reps: 10 });
});

it('las sesiones listas de casa usan el mismo relleno', () => {
  const o = options(mine);
  const list = listSessions({
    durationMin: 45,
    constraints: calm,
    poolLengthM: 25,
    medianSwimM: null,
    swimEquipment: [],
    catalog: o.catalog,
    allowedPlaces: mine.places,
    home: o.home,
    gymActivity: 'casa',
  });
  const gym = list.filter((s) => s.sport !== 'alberca');
  expect(gym.filter((s) => !s.workout).map((s) => [s.title, s.blocked])).toEqual([
    ['Trabajo en seco con ligas', 'equipo'],
  ]);
});

it('nunca rellena con un ejercicio de experto; si no hay otro, lo explica', () => {
  const gear = homeGear({}, []);
  const strength = strengthCatalog(full, { pain: [] } as never, calm, false);
  const catalog = homeCatalog(strength, { gear, starting, goal: 'ganar', minRir: 1 });
  const notes: string[] = [];
  for (const t of GYM_TEMPLATES) {
    const w = resolveGymTemplate(t, {
      durationMin: 45,
      constraints: calm,
      place: 'cualquiera',
      allowedPlaces: gear.places,
      catalog,
      home: { catalog: full, gear },
    });
    const ids = w?.gym_exercises!.map((e) => e.exercise_id) ?? [];
    expect(ids, t.id).not.toContain('fx_Handstand_Push-Ups');
    if (w?.short_note) notes.push(w.short_note);
  }
  expect(notes).toContain('Sin mancuernas quedan pocas opciones de hombro');
});
