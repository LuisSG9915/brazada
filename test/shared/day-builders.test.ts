import { it, expect } from 'vitest';
import {
  buildWalkSuggestion,
  buildCoachFocus,
  tomorrowNote,
  availableModes,
  buildSport,
  buildSportWorkout,
} from '../../src/shared/day-builders';
import type { DerivedConstraints, ReadinessSummary } from '../../src/shared/readiness';

const none = { codes: [], labels_es: [], volume_factor: 1, rpe_max: 8 } as unknown as DerivedConstraints;
const ok = {} as unknown as ReadinessSummary;

it('caminata: distancia = minutos × 5 km/h ligero, 1 decimal', () => {
  const w = buildWalkSuggestion({ goal: 'perder', dayMinutes: 60, lastWalks: [], constraints: none });
  expect(w).toMatchObject({
    kind: 'walk',
    template_id: 'walk_auto',
    walk: { minutes: 40, distance_km: 3.3, pace: 'ligero' },
  });
});
it('caminata: sin_impacto_pierna fuerza ritmo suave', () => {
  const w = buildWalkSuggestion({
    goal: 'perder',
    dayMinutes: 60,
    lastWalks: [],
    constraints: { ...none, codes: ['sin_impacto_pierna'] } as DerivedConstraints,
  });
  expect(w.walk).toMatchObject({ pace: 'suave', distance_km: 2.7 });
});
it('caminata: estado malo no sube y respeta rpe_max', () => {
  const lw = [
    { duration_min: 30, rpe: 3 },
    { duration_min: 30, rpe: 3 },
  ];
  const w = buildWalkSuggestion({
    goal: 'mantener',
    dayMinutes: 60,
    lastWalks: lw,
    constraints: { ...none, volume_factor: 0.7, rpe_max: 3 } as DerivedConstraints,
  });
  expect(w.walk!.minutes).toBe(30);
  expect(w.target_rpe).toBe(3);
});
it('caminata: la nota de progresión va en rationale_es', () => {
  const w = buildWalkSuggestion({
    goal: 'mantener',
    dayMinutes: 60,
    lastWalks: [{ duration_min: 30, rpe: 6 }],
    constraints: none,
  });
  expect(w.rationale_es).toContain('Subimos de 30 a 35 min');
});
it('enfoque con entrenador según estado', () => {
  expect(
    buildCoachFocus({
      activity: 'natacion',
      minutes: 60,
      readiness: ok,
      constraints: { ...none, codes: ['sin_paletas'] } as DerivedConstraints,
    }).coach!.focus_es,
  ).toBe('Hoy cuida el hombro: avísale a tu entrenador.');
  expect(
    buildCoachFocus({
      activity: 'natacion',
      minutes: 60,
      readiness: ok,
      constraints: { ...none, codes: ['solo_recuperacion'] } as DerivedConstraints,
    }).coach!.focus_es,
  ).toBe('Hoy suave: pide una sesión ligera.');
  expect(buildCoachFocus({ activity: 'gimnasio', minutes: 60, readiness: ok, constraints: none }).coach!.focus_es).toBe(
    'Hoy puedes apretar.',
  );
  const m = buildCoachFocus({
    activity: 'gimnasio',
    minutes: 45,
    readiness: ok,
    constraints: { ...none, volume_factor: 0.9, labels_es: ['Algo'] } as DerivedConstraints,
  });
  expect(m).toMatchObject({
    kind: 'coach',
    template_id: 'coach_focus',
    estimated_duration_min: 45,
    target_rpe: 7,
    title: 'Clase con entrenador',
  });
  expect(m.coach!.focus_es).toBe('Hoy a ritmo moderado.');
  expect(m.rationale_es).toContain('Algo');
  const m2 = buildCoachFocus({
    activity: 'gimnasio',
    minutes: 45,
    readiness: ok,
    constraints: { ...none, volume_factor: 0.9, labels_es: ['Hombro sensible.'] } as DerivedConstraints,
  });
  expect(m2.rationale_es).not.toContain('..');
  expect(m2.rationale_es).toContain('Hombro sensible.');
});
it('mañana natación y hoy casa/gimnasio → nota', () => {
  expect(tomorrowNote({ activity: 'natacion', minutes: 60, coach: true }, 'casa')).toBe(
    'Mañana nadas: hoy mejor piernas y core.',
  );
  expect(tomorrowNote({ activity: 'natacion', minutes: 60, coach: true }, 'caminata')).toBeNull();
  expect(tomorrowNote({ activity: 'descanso', minutes: 30, coach: false }, 'casa')).toBeNull();
});
it('availableModes solo ofrece lo marcado más descanso', () => {
  expect(availableModes(['caminata', 'casa'])).toEqual(['casa', 'caminata', 'descanso']);
});

it('availableModes incluye deportes marcados', () => {
  expect(availableModes(['futbol', 'carrera'])).toEqual(['carrera', 'futbol', 'descanso']);
});

it('deporte: base rpe 6 → media, sin tope', () => {
  const s = buildSport('carrera', 45, null);
  expect(s).toMatchObject({ kind: 'sport', activity: 'carrera', minutes: 45, rpe: 6, intensity: 'media' });
  expect(s.text).toBe('Correr 45 min a ritmo medio');
});
it('deporte: tope rpeMax baja a suave', () => {
  const s = buildSport('futbol', 60, 4);
  expect(s).toMatchObject({ rpe: 4, intensity: 'suave' });
  expect(s.text).toBe('Fútbol 60 min, suave');
});
it('deporte: rpeMax alto no sube sobre 6; texto sin RPE', () => {
  const s = buildSport('bici', 30, 9);
  expect(s.rpe).toBe(6);
  for (const a of ['carrera', 'bici', 'futbol'] as const) expect(buildSport(a, 30, 3).text).not.toContain('RPE');
});

const knee = { ...none, codes: ['sin_impacto_pierna'] } as DerivedConstraints;

it.each(['carrera', 'futbol'] as const)('rodilla con dolor: %s se cambia por caminata suave', (a) => {
  const w = buildSportWorkout(a, 60, knee);
  expect(w).toMatchObject({
    kind: 'walk',
    activity: 'caminata',
    walk: { pace: 'suave' },
    rationale_es: 'Hoy mejor una caminata suave: cuida la pierna.',
  });
  expect(w.sport).toBeUndefined();
  expect(w.target_rpe).toBeLessThanOrEqual(3);
});
it('rodilla con dolor: la caminata usa el objetivo y el historial, con tope en los minutos del día', () => {
  const lastWalks = [{ duration_min: 20, rpe: 7 }];
  expect(buildSportWorkout('futbol', 60, knee, { goal: 'perder', lastWalks }).walk!.minutes).toBe(20);
  expect(buildSportWorkout('futbol', 30, knee, { goal: 'perder', lastWalks: [] }).walk!.minutes).toBe(30);
});
it('rodilla con dolor: bici sí, pero suave', () => {
  const w = buildSportWorkout('bici', 60, knee);
  expect(w).toMatchObject({
    kind: 'sport',
    activity: 'bici',
    target_rpe: 4,
    sport: { intensity: 'suave', minutes: 60 },
  });
  expect(buildSportWorkout('bici', 60, { ...knee, rpe_max: 3 } as DerivedConstraints).target_rpe).toBe(3);
});
it('deporte: volume_factor recorta minutos a múltiplos de 5, mínimo 15', () => {
  const vf = (volume_factor: number) => ({ ...none, volume_factor }) as DerivedConstraints;
  const w = buildSportWorkout('futbol', 60, vf(0.75));
  expect(w).toMatchObject({ estimated_duration_min: 45, sport: { minutes: 45, text: 'Fútbol 45 min a ritmo medio' } });
  expect(buildSportWorkout('futbol', 45, vf(0.9)).sport!.minutes).toBe(40);
  expect(buildSportWorkout('futbol', 15, vf(0.7)).sport!.minutes).toBe(15);
  expect(buildSportWorkout('futbol', 60, vf(1)).sport!.minutes).toBe(60);
});
