import { expect, it } from 'vitest';
import type { PlayerStep } from '../../src/web/rutina-player';
import { canPair, doneBefore, linkPair, nextPos, pairAt, restAfter, skipInPair, type Pos } from '../../src/web/superset';

const s = (exercise_id: string, sets: number, over: Partial<PlayerStep> = {}): PlayerStep =>
  ({ exercise_id, name: exercise_id, images: [], sets, reps: 10, rir: 2, rest_s: 60, ...over });
const walk = (steps: PlayerStep[]) => {
  const out: string[] = [];
  for (let p: Pos | null = { exIdx: 0, setIdx: 0 }; p; p = nextPos(steps, p)) out.push(`${steps[p.exIdx]!.exercise_id}${p.setIdx + 1}`);
  return out.join(' ');
};
const w = (list: PlayerStep[]) => ({ gym_exercises: list }) as never;
const ids = (x: unknown) => (x as { gym_exercises: PlayerStep[] }).gym_exercises.map((e) => `${e.exercise_id}${e.sets}${e.superset_next ? '+' : ''}`);

it('sin parejas va en línea; en pareja alterna y termina lo que sobre de cada uno', () => {
  expect(walk([s('a', 2), s('b', 2)])).toBe('a1 a2 b1 b2');
  expect(walk([s('z', 1), s('a', 2, { superset_next: true }), s('b', 2), s('c', 1)])).toBe('z1 a1 b1 a2 b2 c1');
  expect(walk([s('a', 3, { superset_next: true }), s('b', 1), s('c', 1)])).toBe('a1 b1 a2 a3 c1');
  expect(walk([s('a', 1, { superset_next: true }), s('b', 3)])).toBe('a1 b1 b2 b3');
  // Una marca suelta al final no rompe nada.
  expect(walk([s('a', 2, { superset_next: true })])).toBe('a1 a2');
});

it('cuenta el avance en el orden en que se hacen', () => {
  const steps = [s('a', 2, { superset_next: true }), s('b', 2), s('c', 1)];
  expect([[0, 0], [1, 0], [0, 1], [1, 1], [2, 0]].map(([exIdx, setIdx]) => doneBefore(steps, { exIdx: exIdx!, setIdx: setIdx! }))).toEqual([0, 1, 2, 3, 4]);
  expect([0, 1, 2].map((i) => pairAt(steps, i))).toEqual([0, 0, null]);
});

it('entre los dos solo hay cambio; al cerrar la vuelta, el descanso más largo', () => {
  const steps = [s('a', 2, { superset_next: true, rest_s: 45 }), s('b', 2, { rest_s: 90 }), s('c', 1, { rest_s: 0 })];
  expect(restAfter(steps, { exIdx: 0, setIdx: 0 })).toBe(15);
  expect(restAfter(steps, { exIdx: 1, setIdx: 0 })).toBe(90);
  expect(restAfter(steps, { exIdx: 2, setIdx: 0 })).toBe(60);
  expect(restAfter([s('a', 2, { superset_next: true, rest_s: 90 }), s('b', 1, { rest_s: 45 })], { exIdx: 0, setIdx: 1 })).toBe(90);
});

it('solo junta ejercicios que no se estorban', () => {
  const m = new Map([['banca', ['pecho', 'tríceps', 'hombro']], ['remo', ['espalda', 'bíceps']], ['tri', ['tríceps']], ['bi', ['bíceps']],
    ['ex_sentadilla', ['cuádriceps']], ['ex_peso_muerto', ['espalda baja']]]);
  const can = (a: string, b: string) => canPair([s(a, 3), s(b, 3)], 0, m);
  expect(can('banca', 'remo')).toBe(true);
  expect(can('bi', 'tri')).toBe(true);
  expect(can('banca', 'tri')).toBe(false);
  expect(can('ex_sentadilla', 'ex_peso_muerto')).toBe(false);
  expect(can('banca', 'desconocido')).toBe(false);
  expect(canPair([s('banca', 3), s('remo', 3, { block: 'cardio' })], 0, m)).toBe(false);
  expect(canPair([s('banca', 3)], 0, m)).toBe(false);
  // Tres seguidos no: el segundo ya está en otra pareja.
  expect(canPair([s('banca', 3), s('remo', 3, { superset_next: true }), s('tri', 3)], 0, m)).toBe(false);
  expect(canPair([s('bi', 3, { superset_next: true }), s('banca', 3), s('remo', 3)], 1, m)).toBe(false);
});

it('juntar y separar solo cambia la marca', () => {
  const on = linkPair(w([s('a', 2), s('b', 2)]), 0, true);
  expect(ids(on)).toEqual(['a2+', 'b2']);
  expect(ids(linkPair(on, 0, false))).toEqual(['a2', 'b2']);
});

it('saltar uno deja que el otro termine', () => {
  const base = () => w([s('a', 3, { superset_next: true }), s('b', 3), s('c', 1)]);
  const skip = (e: number, d: number) => { const r = skipInPair(base(), e, 0, d); return [ids(r.workout), r.to]; };
  expect(skip(0, 0)).toEqual([['b3', 'c1'], { exIdx: 0, setIdx: 0 }]);
  expect(skip(0, 1)).toEqual([['a1+', 'b3', 'c1'], { exIdx: 1, setIdx: 1 }]);
  expect(skip(1, 0)).toEqual([['a3', 'c1'], { exIdx: 0, setIdx: 1 }]);
  expect(skip(1, 1)).toEqual([['a3+', 'b1', 'c1'], { exIdx: 0, setIdx: 2 }]);
  expect(skip(1, 2)).toEqual([['a3+', 'b2', 'c1'], { exIdx: 2, setIdx: 0 }]);
  const end = skipInPair(w([s('a', 1, { superset_next: true }), s('b', 1)]), 1, 0, 0);
  expect([ids(end.workout), end.to]).toEqual([['a1'], null]);
});
