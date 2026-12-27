import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/preact';

vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(),
  apiFetch: vi.fn(async () => {
    throw new Error('offline');
  }),
}));

import { localDb } from '../../src/web/db/local';
import { WorkoutSets, summarizeSets } from '../../src/web/components/WorkoutSets';

const ex = (id: string, name: string) => ({ id, name, muscle_groups: [], place: 'casa', images: [] });
const gs = (ord: number, exercise_id: string, extra: Record<string, unknown>) => ({
  id: `g${ord}`,
  workout_id: 'w1',
  ord,
  exercise_id,
  reps: null,
  weight_kg: null,
  rir: null,
  updated_at: 'x',
  ...extra,
});

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('resume calentamiento, pesas por ejercicio e intervalos hechos de los recetados', () => {
  const names = new Map([
    ['fx_Dead_Bug', 'Bicho muerto'],
    ['ex_sentadilla', 'Sentadilla'],
    ['ex_plancha', 'Plancha'],
    ['fx_Rope_Jumping', 'Salto con cuerda'],
  ]);
  const parts = summarizeSets(
    [
      gs(1, 'fx_Dead_Bug', { block: 'calentamiento', duration_s: 50 }),
      gs(2, 'ex_sentadilla', { reps: 10, weight_kg: 20 }),
      gs(3, 'ex_sentadilla', { reps: 10, weight_kg: 20 }),
      gs(4, 'ex_sentadilla', { reps: 8, weight_kg: 22.5 }),
      gs(5, 'ex_plancha', { reps: 40 }),
      ...[6, 7, 8].map((o) => gs(o, 'fx_Rope_Jumping', { block: 'cardio', duration_s: 20, rounds: 8 })),
      gs(9, 'fx_Rope_Jumping', { block: 'cardio', duration_s: 12, rounds: 8 }),
    ],
    [],
    names,
    'metric',
  );
  expect(parts).toEqual([
    { title: 'Calentamiento', items: ['Bicho muerto · 50 s'] },
    { title: 'Pesas', items: ['Sentadilla · 10 × 20 kg, 10 × 20 kg, 8 × 22.5 kg', 'Plancha · 40 s'] },
    { title: 'Cardio', items: ['Salto con cuerda · 4 de 8 intervalos · 20, 20, 20, 12 s'] },
  ]);
});

it('sin bloques las pesas van sin título; las series viejas de cuerda muestran repeticiones', () => {
  const parts = summarizeSets(
    [gs(1, 'ex_x', { reps: 12 }), gs(2, 'fx_Rope_Jumping', { reps: 100 }), gs(3, 'ex_x', { reps: 12 })],
    [],
    new Map(),
    'metric',
  );
  expect(parts).toEqual([{ title: null, items: ['Ejercicio · 12, 12', 'Ejercicio · 100'] }]);
});

it('natación: bloques con repeticiones, distancia, estilo y descanso', () => {
  const parts = summarizeSets(
    [],
    [
      {
        id: 's1',
        workout_id: 'w1',
        ord: 1,
        block: 'calentamiento',
        reps: 4,
        distance_m: 50,
        stroke: 'crol',
        rest_s: 20,
        updated_at: 'x',
      },
      {
        id: 's2',
        workout_id: 'w1',
        ord: 2,
        block: 'principal',
        reps: 6,
        distance_m: 100,
        stroke: null,
        rest_s: null,
        updated_at: 'x',
      },
    ],
    new Map(),
    'metric',
  );
  expect(parts).toEqual([
    { title: null, items: ['Calentamiento · 4 × 50 m crol · 20 s desc.', 'Principal · 6 × 100 m'] },
  ]);
});

it('el desplegable lee las series del teléfono, ignora las borradas y no aparece sin series', async () => {
  await localDb.exercises.bulkPut([ex('ex_sentadilla', 'Sentadilla')] as any);
  await localDb
    .table('gym_set')
    .bulkPut([
      gs(1, 'ex_sentadilla', { reps: 10, weight_kg: 20 }),
      gs(2, 'ex_sentadilla', { reps: 9, weight_kg: 20, deleted_at: 'y' }),
      { ...gs(3, 'ex_sentadilla', { reps: 7 }), workout_id: 'otro' },
    ]);
  const { container } = render(
    <ul>
      <WorkoutSets workoutId="w1" />
      <WorkoutSets workoutId="vacio" />
    </ul>,
  );
  fireEvent.click(await screen.findByText('Ver series'));
  const box = container.querySelector('details')!;
  expect(within(box as HTMLElement).getByText('Sentadilla · 10 × 20 kg')).toBeTruthy();
  expect(container.querySelectorAll('details')).toHaveLength(1);
});

it('en una superserie junta las series de cada ejercicio', () => {
  const row = (ord: number, exercise_id: string, reps: number) => ({ ord, exercise_id, reps, weight_kg: null });
  expect(
    summarizeSets(
      [row(1, 'a', 10), row(2, 'b', 8), row(3, 'a', 9), row(4, 'b', 7)],
      [],
      new Map([
        ['a', 'Press'],
        ['b', 'Remo'],
      ]),
      'metric',
    ),
  ).toEqual([{ title: null, items: ['Press · 10, 9', 'Remo · 8, 7'] }]);
});

it('una serie vieja sin repeticiones no se muestra como «null»', () => {
  const names = new Map([['ex_curl', 'Curl con barra']]);
  expect(summarizeSets([gs(1, 'ex_curl', {})], [], names, 'metric')).toEqual([]);
  expect(
    JSON.stringify(
      summarizeSets(
        [gs(1, 'ex_curl', { reps: 8, weight_kg: 20 }), gs(2, 'ex_curl', { weight_kg: 20 })],
        [],
        names,
        'metric',
      ),
    ),
  ).not.toContain('null ');
  expect(
    summarizeSets([gs(1, 'ex_curl', { reps: 8, weight_kg: 20 }), gs(2, 'ex_curl', {})], [], names, 'metric')[0]!.items,
  ).toEqual(['Curl con barra · 8 × 20 kg']);
});

it('cardio seguido se lee en minutos, no como un intervalo', () => {
  const names = new Map([['e', 'Elíptica']]);
  expect(summarizeSets([gs(1, 'e', { block: 'cardio', duration_s: 1200 })], [], names, 'metric')[0]!.items).toEqual([
    'Elíptica · 20 min',
  ]);
  expect(
    summarizeSets(
      [gs(1, 'e', { block: 'cardio', duration_s: 3600 }), gs(2, 'e', { block: 'cardio', duration_s: 900 })],
      [],
      names,
      'metric',
    )[0]!.items,
  ).toEqual(['Elíptica · 75 min']);
});

it('el detalle dice cuándo el peso es de cada mancuerna', () => {
  const names = new Map([
    ['fx_Dumbbell_Squat', 'Sentadilla'],
    ['ex_press_banca', 'Banca'],
  ]);
  const rows = [
    gs(1, 'fx_Dumbbell_Squat', { reps: 10, weight_kg: 8 }),
    gs(2, 'fx_Dumbbell_Squat', { reps: 9, weight_kg: 8 }),
    gs(3, 'ex_press_banca', { reps: 5, weight_kg: 60 }),
    gs(4, 'fx_Dumbbell_Lunges', { reps: 10 }),
  ];
  expect(summarizeSets(rows, [], names, 'metric')[0]!.items).toEqual([
    'Sentadilla · 10 × 8 kg, 9 × 8 kg · cada una',
    'Banca · 5 × 60 kg',
    'Ejercicio · 10',
  ]);
});
