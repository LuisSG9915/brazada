import { describe, expect, it } from 'vitest';
import {
  filterExercises,
  groupByMonth,
  listSessions,
  monthSummary,
  muscleOf,
  sessionOfDay,
  sportOf,
  workoutName,
  type SessionContext,
  type WorkoutRow,
} from '../../src/shared/exercise-library';
import { GYM_TEMPLATES } from '../../src/shared/workout-templates';

const row = (id: string, local_date: string, kind: string, x: Partial<WorkoutRow> = {}): WorkoutRow => ({
  id,
  local_date,
  kind,
  duration_min: 30,
  ...x,
});
const rows = [
  row('a', '2026-12-02', 'swim', { distance_m: 1500 }),
  row('b', '2026-12-20', 'swim', { distance_m: 500 }),
  row('c', '2026-12-10', 'swim', { deleted_at: '2026-12-11T00:00:00Z' }),
  row('d', '2026-11-30', 'swim', { distance_m: 900 }),
  row('e', '2026-12-05', 'gym'),
  row('f', '2026-12-06', 'other', { activity: 'bici' }),
  row('g', '2026-12-07', 'other', { activity: 'otro' }),
];
const catalog = [...new Set(GYM_TEMPLATES.flatMap((t) => t.slots.flatMap((s) => s.candidates)))].map((id) => ({
  id,
  name: id,
  muscle_groups: ['core'],
  place: 'casa',
  images: [],
}));
const ctx = (codes: string[] = [], x: Partial<SessionContext> = {}): SessionContext => ({
  durationMin: 45,
  constraints: { codes: codes as any, labels_es: [], volume_factor: 1, rpe_max: 10 } as any,
  poolLengthM: 25,
  medianSwimM: null,
  swimEquipment: ['aletas'],
  catalog,
  gymActivity: 'gimnasio',
  ...x,
});
const find = (list: ReturnType<typeof listSessions>, id: string) => list.find((s) => s.id === id)!;

describe('entrenos guardados', () => {
  it('el resumen del mes no cuenta borrados, otros meses ni otros deportes', () => {
    expect(monthSummary(rows, 'alberca', '2026-12-21')).toEqual({ sessions: 2, minutes: 60, distance_m: 2000 });
    expect(monthSummary(rows, 'cardio', '2026-12-21').sessions).toBe(1);
  });
  it('agrupa por mes del más reciente al más antiguo; la actividad libre solo sale en Todos', () => {
    expect(groupByMonth(rows).map((m) => [m.month, m.rows.map((r) => r.id).join('')])).toEqual([
      ['2026-12', 'bgfea'],
      ['2026-11', 'd'],
    ]);
    expect(groupByMonth(rows, 'cardio').flatMap((m) => m.rows.map((r) => r.id))).toEqual(['f']);
  });
});

describe('ejercicios', () => {
  const list = [
    { name: 'Press de banca', muscle_groups: ['pecho', 'tríceps'], place: 'barra' },
    { name: 'Curl de bíceps', muscle_groups: ['bíceps'], place: 'mancuernas' },
  ];
  it('usa el músculo principal, sin acentos, y gimnasio abarca barra', () => {
    expect(list.map(muscleOf)).toEqual(['pecho', 'brazo']);
    expect(muscleOf({ muscle_groups: [] })).toBeNull();
    expect(filterExercises(list, { q: 'BICEPS' }).map((x) => x.name)).toEqual(['Curl de bíceps']);
    expect(filterExercises(list, { place: 'gimnasio' }).map((x) => x.name)).toEqual(['Press de banca']);
    expect(filterExercises(list, { muscle: 'pecho', q: 'curl' })).toEqual([]);
    const byLevel = ['ex_plancha', 'fx_Front_Barbell_Squat', 'propio'].map((id) => ({
      id,
      name: id,
      muscle_groups: ['core'],
      place: 'casa',
    }));
    expect(filterExercises(byLevel, { level: 'experto' }).map((x) => x.id)).toEqual(['fx_Front_Barbell_Squat']);
    expect(filterExercises(byLevel, { level: null })).toHaveLength(3);
    expect(muscleOf({ muscle_groups: ['cuello'] })).toBe('espalda');
  });
});

describe('sesiones', () => {
  it('sin avisos todas se pueden hacer', () => {
    expect(
      listSessions(ctx())
        .filter((s) => !s.workout)
        .map((s) => s.id),
    ).toEqual([]);
  });
  it('con dolor de hombro bloquea empuje y no mete ejercicios vedados', () => {
    const list = listSessions(ctx(['sin_empuje_hombro']));
    expect(find(list, 'gym_empuje_tren_sup')).toMatchObject({ workout: null, blocked: 'avisos' });
    const ids = list.flatMap((s) => s.workout?.gym_exercises?.map((e) => e.exercise_id) ?? []);
    expect(ids).not.toContain('ex_lagartijas');
  });
  it('con solo_recuperacion no ofrece velocidad ni pierna', () => {
    const list = listSessions(ctx(['solo_recuperacion']));
    expect(find(list, 'swim_vel_01').workout).toBeNull();
    expect(find(list, 'gym_pierna_potencia').workout).toBeNull();
    expect(find(list, 'swim_rec_01').workout).not.toBeNull();
  });
  it('sin catálogo dice que falta equipo y la alberca sigue disponible', () => {
    const list = listSessions(ctx([], { catalog: [] }));
    expect(find(list, 'gym_fullbody_nadador')).toMatchObject({ workout: null, blocked: 'equipo' });
    expect(find(list, 'swim_tec_01').workout).not.toBeNull();
  });
  it('en alberca de 50 m no propone tramos de 25', () => {
    const blocks = listSessions(ctx([], { poolLengthM: 50 })).flatMap((s) => s.workout?.swim_blocks ?? []);
    expect(blocks.every((b) => b.distance_m % 50 === 0)).toBe(true);
  });
  it('la sesión del día es estable y nunca es una bloqueada', () => {
    const list = listSessions(ctx(['solo_recuperacion']));
    const s = sessionOfDay(list, '2026-12-21');
    expect(s?.workout).toBeTruthy();
    expect(sessionOfDay(list, '2026-12-21')?.id).toBe(s?.id);
    expect(sessionOfDay([], '2026-12-21')).toBeNull();
  });
});

it('el cardio de máquina cuenta en Cardio y se llama como la máquina', () => {
  expect(sportOf({ kind: 'other', activity: 'cardio' })).toBe('cardio');
  expect(workoutName({ kind: 'other', activity: 'cardio', title: 'Elíptica' })).toBe('Elíptica');
  expect(workoutName({ kind: 'other', activity: 'carrera', title: 'Semana 1' })).toBeNull();
});

describe('buscador en palabras de la gente', () => {
  const ex = (name: string, ...muscle_groups: string[]) => ({ id: name, name, muscle_groups, place: 'casa' });
  const list = [
    ex('Sentadilla goblet', 'cuádriceps'),
    ex('Zancadas caminando', 'cuádriceps'),
    ex('Lagartijas', 'pecho', 'tríceps'),
    ex('Plancha', 'core'),
    ex('Press de banca', 'pecho'),
    ex('Presión de palmas', 'pecho'),
    ex('Crunch', 'core'),
    ex('Peso muerto', 'espalda baja', 'femoral'),
    ex('Remo', 'espalda'),
    ex('Elevación de talones', 'pantorrilla'),
    ex('Abdominal en máquina', 'core'),
  ];
  const q = (text: string) => filterExercises(list, { q: text }).map((x) => x.name);
  it('plurales y sinónimos', () => {
    expect(q('sentadillas')).toEqual(['Sentadilla goblet']);
    expect(q('desplantes')).toEqual(['Zancadas caminando']);
    expect(q('flexiones de pecho')).toEqual(['Lagartijas']);
    expect(filterExercises([ex('Elevación lateral', 'hombro')], { q: 'deltoides' })).toHaveLength(1);
    expect(q('chamorro')).toEqual(['Elevación de talones']);
  });
  it('por músculo principal, después de lo que coincide por nombre', () => {
    expect(q('abdomen')).toEqual(['Abdominal en máquina', 'Crunch', 'Plancha']);
    expect(q('espalda')).toEqual(['Peso muerto', 'Remo']);
    // Si se escribe el músculo, primero los que lo trabajan: «Rodillas al pecho» no va antes que el press.
    expect(filterExercises([...list, ex('Rodillas al pecho', 'core')], { q: 'pecho' }).map((x) => x.name)).toEqual([
      'Lagartijas',
      'Presión de palmas',
      'Press de banca',
      'Rodillas al pecho',
    ]);
    // Los secundarios no cuentan: «tríceps» no trae las lagartijas.
    expect(q('tríceps')).toEqual([]);
  });
  it('no afloja lo que ya era exacto', () => {
    expect(q('press')).toEqual(['Press de banca']);
    expect(q('')).toHaveLength(list.length);
    expect(q('de')).toEqual(['Elevación de talones', 'Presión de palmas', 'Press de banca']);
    expect(q('xyz')).toEqual([]);
  });
});

it('«Empezar» prefiere lo que menos se ha trabajado; con carga igual, rota como siempre', () => {
  const s = (id: string, ...ids: string[]) =>
    ({
      id,
      sport: 'pesas',
      title: id,
      summary: '',
      focus: '',
      blocked: null,
      workout: { gym_exercises: ids.map((exercise_id) => ({ exercise_id })) },
    }) as never;
  const list = [s('empuje', 'press', 'fondos', 'otro'), s('jalon', 'remo', 'curl'), s('pierna', 'sentadilla')];
  // Empate en lo principal: gana la que menos repite lo recién hecho, no la que toque por fecha.
  const tie = [s('a', 'x', 'y', 'hecho'), s('b', 'y', 'x', 'nuevo')];
  for (const d of ['2026-12-21', '2026-12-22'])
    expect(sessionOfDay(tie, d, (id) => ({ x: 2, y: 2, hecho: 5 })[id] ?? 0)?.id).toBe('b');
  // Y no se repite la que se acaba de hacer si hay otra.
  expect(sessionOfDay(tie, '2026-12-21', () => 0, new Set(['x', 'y', 'nuevo']))?.id).toBe('a');
  expect(sessionOfDay([tie[1]!], '2026-12-21', () => 0, new Set(['x', 'y', 'nuevo']))?.id).toBe('b');
  const load = (id: string) => ({ press: 6, fondos: 6, remo: 3, curl: 3 })[id] ?? 0;
  for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) {
    expect(sessionOfDay(list, d, load)?.id).toBe('pierna');
    expect(sessionOfDay(list, d, () => 2)?.id).toBe(sessionOfDay(list, d)?.id);
  }
});
