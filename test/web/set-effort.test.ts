import { beforeEach, expect, it, vi } from 'vitest';
import { effortOf, nextSetWeight, rirOf, stepWeight } from '../../src/web/set-effort';
import { movedKg, newMarks } from '../../src/web/session-recap';
import type { PlayerStep } from '../../src/web/rutina-player';

const audio = vi.hoisted(() => ({
  playGo: vi.fn(),
  playTick: vi.fn(),
  playTone: vi.fn(),
  speakEs: vi.fn(),
  vibrate: vi.fn(),
}));
vi.mock('../../src/web/workout-audio', () => audio);
const clips = vi.hoisted(() => ({ ready: true }));
vi.mock('../../src/web/voz-clips', () => ({
  clipsFor: (t: string) => (clips.ready || ['1', '2', '3'].includes(t) ? [t] : null),
}));
import { repCue } from '../../src/web/rhythm-cues';

beforeEach(() => {
  Object.values(audio).forEach((f) => f.mockClear());
  clips.ready = true;
});
const step = (exercise_id: string, over: Partial<PlayerStep> = {}): PlayerStep => ({
  exercise_id,
  name: exercise_id,
  images: [],
  sets: 3,
  reps: 10,
  rir: 2,
  rest_s: 60,
  ...over,
});

it('esfuerzo ↔ RIR', () => {
  expect([rirOf('facil', 2), rirOf('bien', 2), rirOf('pesada', 2), rirOf('pesada', 0)]).toEqual([4, 2, 1, 0]);
  expect(effortOf('4', 2)).toBe('facil');
  expect(effortOf('', 2)).toBeNull();
});
it('un solo escalón según el equipo, en la unidad mostrada', () => {
  expect(nextSetWeight('12', 'facil', step('ex_curl_martillo'), 'metric')).toBe('14');
  expect(nextSetWeight('40', 'facil', step('ex_press_banca'), 'metric')).toBe('42.5');
  expect(nextSetWeight('70', 'pesada', step('ex_prensa'), 'metric')).toBe('65');
  expect(nextSetWeight('95', 'facil', step('ex_press_banca'), 'imperial')).toBe('100');
  expect(nextSetWeight('12', 'bien', step('ex_curl_martillo'), 'metric')).toBe('12');
});
it('nunca a cero ni bajo la barra vacía; en descarga no sube; sin peso no inventa', () => {
  expect(stepWeight('2', -1, step('ex_curl_martillo'), 'metric')).toBe('2');
  expect(stepWeight('20', -1, step('ex_press_banca'), 'metric')).toBe('20');
  expect(stepWeight('45', -1, step('ex_press_banca'), 'imperial')).toBe('45');
  expect(
    nextSetWeight(
      '12',
      'facil',
      step('ex_curl_martillo', { progression_note: 'Semana de descarga: menos series' }),
      'metric',
    ),
  ).toBe('12');
  expect(stepWeight('', 1, step('ex_curl_martillo'), 'metric')).toBe('');
});
it('cada repetición da un solo aviso', () => {
  repCue(4, 10, 4, 'voice', 'standard');
  expect(audio.speakEs).toHaveBeenCalledWith('4', 'voice', 'standard');
  expect(audio.playTone).not.toHaveBeenCalled();
  audio.speakEs.mockClear();
  repCue(8, 10, 4, 'voice', 'standard');
  expect(audio.speakEs.mock.calls.map((c) => c[0])).toEqual(['Dos más.']);
});
it('sin todos los números grabados, o muy rápido, cuenta con tonos; en silencio solo vibra', () => {
  clips.ready = false;
  repCue(2, 10, 4, 'voice', 'standard');
  clips.ready = true;
  repCue(8, 10, 0.7, 'voice', 'standard');
  expect(audio.speakEs).not.toHaveBeenCalled();
  expect(audio.playTone).toHaveBeenCalledTimes(2);
  audio.vibrate.mockClear();
  repCue(2, 10, 4, 'mute', 'standard');
  expect(audio.playTone).toHaveBeenCalledTimes(2);
  expect(audio.speakEs).not.toHaveBeenCalled();
  expect(audio.vibrate).toHaveBeenCalledTimes(1);
});

it('con voz de movimiento, la repetición se cierra con un tono; «dos más» sí se dice', () => {
  repCue(2, 10, 4, 'voice', 'standard', true);
  expect(audio.speakEs).not.toHaveBeenCalled();
  expect(audio.playTone).toHaveBeenCalledTimes(1);
  expect(audio.vibrate).toHaveBeenCalledTimes(1);
  repCue(8, 10, 4, 'voice', 'standard', true);
  expect(audio.speakEs.mock.calls.map((c) => c[0])).toEqual(['Dos más.']);
});

const entry = (exercise_id: string, name: string, reps: string, weight_kg: string) => ({
  exercise_id,
  name,
  reps,
  weight_kg,
  rir: '',
});
it('kilos: sin planchas ni bloques', () => {
  expect(
    movedKg([
      entry('a', 'Press', '10', '12'),
      entry('ex_plancha', 'Plancha', '40', '10'),
      { ...entry('b', 'Cuerda', '', ''), block: 'cardio' },
    ]),
  ).toBe(120);
});
it('marca solo si supera lo anterior; la primera vez no cuenta', () => {
  const w = [{ id: 'w', local_date: '2026-12-01' }];
  const s = [{ workout_id: 'w', exercise_id: 'a', reps: 10, weight_kg: 12 }];
  expect(newMarks([entry('a', 'Press', '10', '14')], '2026-12-10', w, s)).toMatchObject([
    { name: 'Press', weight_kg: 14 },
  ]);
  expect(newMarks([entry('a', 'Press', '10', '12')], '2026-12-10', w, s)).toEqual([]);
  expect(newMarks([entry('a', 'Press', '10', '14')], '2026-12-10', [], [])).toEqual([]);
  // Ya se hizo más esta misma mañana, o antes era sin peso: no es marca.
  const today = [...w, { id: 'am', local_date: '2026-12-10' }];
  expect(
    newMarks([entry('a', 'Press', '5', '14')], '2026-12-10', today, [
      ...s,
      { workout_id: 'am', exercise_id: 'a', reps: 5, weight_kg: 20 },
    ]),
  ).toEqual([]);
  expect(
    newMarks([entry('a', 'Press', '10', '5')], '2026-12-10', w, [
      { workout_id: 'w', exercise_id: 'a', reps: 10, weight_kg: null },
    ]),
  ).toEqual([]);
  // Se guarda con fecha anterior a otra sesión: no se presume una marca ajena.
  expect(newMarks([entry('a', 'Press', '5', '5')], '2026-11-01', w, s)).toEqual([]);
});

it('más repeticiones con un peso ya hecho es marca aunque antes hubiera uno más pesado', () => {
  const w = [
    { id: 'w', local_date: '2026-12-01' },
    { id: 'x', local_date: '2026-12-02', deleted_at: '2026-12-03' },
  ];
  const s = (reps: number, weight_kg: number, workout_id = 'w') => ({ workout_id, exercise_id: 'a', reps, weight_kg });
  const now = (...sets: [string, string][]) =>
    newMarks(
      sets.map(([r, kg]) => entry('a', 'Press', r, kg)),
      '2026-12-10',
      w,
      before,
    );
  let before = [s(6, 60), s(5, 62.5)];
  expect(now(['10', '60'])).toEqual([{ name: 'Press', mode: 'weight', weight_kg: 60, reps: 10 }]);
  // Manda la serie más pesada de hoy.
  expect(now(['4', '62.5'], ['10', '60'])).toEqual([]);
  // Ya había hecho más con más peso, nunca había usado ese peso, o fue en un entreno que se quitó.
  before = [s(6, 60), s(10, 62.5)];
  expect(now(['10', '60'])).toEqual([]);
  before = [s(5, 62.5)];
  expect(now(['10', '60'])).toEqual([]);
  before = [s(5, 62.5), s(6, 60, 'x')];
  expect(now(['10', '60'])).toEqual([]);
});

it('con los pesos de casa, − y + recorren los que hay y se detienen en los extremos', () => {
  const press = step('fx_Dumbbell_Floor_Press', { place: 'mancuernas' });
  const go = (kg: string, dir: 1 | -1) => stepWeight(kg, dir, press, 'metric', [5, 8, 15]);
  expect([go('8', 1), go('15', 1), go('5', -1), go('10', 1), go('10', -1)]).toEqual(['15', '15', '5', '15', '8']);
  expect(stepWeight('8', 1, press, 'metric', [])).toBe('10');
});
it('con los pesos de casa, «Fácil» no propone un salto grande a media sesión', () => {
  const press = step('fx_Dumbbell_Floor_Press', { place: 'mancuernas' });
  expect(nextSetWeight('8', 'facil', press, 'metric', [5, 8, 15])).toBe('8');
  expect(nextSetWeight('8', 'pesada', press, 'metric', [5, 8, 15])).toBe('8');
  expect(nextSetWeight('10', 'facil', press, 'metric', [8, 10, 12])).toBe('12');
  expect(nextSetWeight('10', 'pesada', press, 'metric', [8, 10, 12])).toBe('8');
});
it('pesos de casa en libras: el número de la mancuerna, sin decimales de conversión', () => {
  const press = step('fx_Dumbbell_Floor_Press', { place: 'mancuernas' });
  expect(stepWeight('20', 1, press, 'imperial', [9.07, 13.61])).toBe('30');
  expect(stepWeight('30', -1, press, 'imperial', [9.07, 13.61])).toBe('20');
});
