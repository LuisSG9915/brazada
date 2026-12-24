import { beforeEach, expect, it, vi } from 'vitest';
import { effortOf, nextSetWeight, rirOf, stepWeight } from '../../src/web/set-effort';
import { movedKg, newMarks } from '../../src/web/session-recap';
import type { PlayerStep } from '../../src/web/rutina-player';

const audio = vi.hoisted(() => ({ playGo: vi.fn(), playTick: vi.fn(), playTone: vi.fn(), speakEs: vi.fn(), vibrate: vi.fn() }));
vi.mock('../../src/web/workout-audio', () => audio);
const clips = vi.hoisted(() => ({ ready: true }));
vi.mock('../../src/web/voz-clips', () => ({ clipsFor: (t: string) => (clips.ready || ['1', '2', '3'].includes(t) ? [t] : null) }));
import { repCue } from '../../src/web/rhythm-cues';

beforeEach(() => { Object.values(audio).forEach((f) => f.mockClear()); clips.ready = true; });
const step = (exercise_id: string, over: Partial<PlayerStep> = {}): PlayerStep =>
  ({ exercise_id, name: exercise_id, images: [], sets: 3, reps: 10, rir: 2, rest_s: 60, ...over });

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
  expect(nextSetWeight('12', 'facil', step('ex_curl_martillo', { progression_note: 'Semana de descarga: menos series' }), 'metric')).toBe('12');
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
it('sin todos los números grabados, o muy rápido, cuenta con tonos; en silencio, nada', () => {
  clips.ready = false;
  repCue(2, 10, 4, 'voice', 'standard');
  clips.ready = true;
  repCue(8, 10, 0.7, 'voice', 'standard');
  expect(audio.speakEs).not.toHaveBeenCalled();
  expect(audio.playTone).toHaveBeenCalledTimes(2);
  repCue(2, 10, 4, 'mute', 'standard');
  expect(audio.playTone).toHaveBeenCalledTimes(2);
});

const entry = (exercise_id: string, name: string, reps: string, weight_kg: string) => ({ exercise_id, name, reps, weight_kg, rir: '' });
it('kilos: sin planchas ni bloques', () => {
  expect(movedKg([entry('a', 'Press', '10', '12'), entry('ex_plancha', 'Plancha', '40', '10'), { ...entry('b', 'Cuerda', '', ''), block: 'cardio' }])).toBe(120);
});
it('marca solo si supera lo anterior; la primera vez no cuenta', () => {
  const w = [{ id: 'w', local_date: '2026-12-01' }];
  const s = [{ workout_id: 'w', exercise_id: 'a', reps: 10, weight_kg: 12 }];
  expect(newMarks([entry('a', 'Press', '10', '14')], '2026-12-10', w, s)).toMatchObject([{ name: 'Press', weight_kg: 14 }]);
  expect(newMarks([entry('a', 'Press', '10', '12')], '2026-12-10', w, s)).toEqual([]);
  expect(newMarks([entry('a', 'Press', '10', '14')], '2026-12-10', [], [])).toEqual([]);
  // Ya se hizo más esta misma mañana, o antes era sin peso: no es marca.
  const today = [...w, { id: 'am', local_date: '2026-12-10' }];
  expect(newMarks([entry('a', 'Press', '5', '14')], '2026-12-10', today, [...s, { workout_id: 'am', exercise_id: 'a', reps: 5, weight_kg: 20 }])).toEqual([]);
  expect(newMarks([entry('a', 'Press', '10', '5')], '2026-12-10', w, [{ workout_id: 'w', exercise_id: 'a', reps: 10, weight_kg: null }])).toEqual([]);
  // Se guarda con fecha anterior a otra sesión: no se presume una marca ajena.
  expect(newMarks([entry('a', 'Press', '5', '5')], '2026-11-01', w, s)).toEqual([]);
});
