import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isTimedExercise } from '../../src/shared/progression';
import { isCardioExercise } from '../../src/shared/workout-templates';
import { CUE_WORDS, NO_CUES, cuesOf, unresolvedPhases } from '../../src/web/exercise-anim/cues';
import { rhythmOf } from '../../src/web/exercise-anim/reps';
import { clipsFor } from '../../src/web/voz-clips';
import { seededCatalog } from '../helpers/catalog';

const strength = seededCatalog().filter((e) => !isTimedExercise(e) && !isCardioExercise(e));
const words = (id: string) => cuesOf(id).map((c) => c.word);

it('sentadilla, lagartija y zancada bajan y suben; press empuja; remo jala', () => {
  expect(words('fx_Dumbbell_Squat')).toEqual(['Bajamos.', 'Subimos.']);
  expect(words('ex_lagartijas')).toEqual(['Bajamos.', 'Subimos.']);
  expect(words('ex_press_banca')).toEqual(['Bajamos.', 'Empujamos.']);
  expect(words('ex_press_militar')).toEqual(['Empujamos.', 'Bajamos.']);
  expect(words('ex_remo_mancuerna')).toEqual(['Jalamos.', 'Bajamos.']);
  expect(words('ex_jalon_pecho')).toEqual(['Jalamos.', 'Subimos.']);
  expect(words('fx_Dumbbell_Lunges')).toEqual(['Paso.', 'Bajamos.', 'Subimos.', 'Paso.', 'Bajamos.', 'Subimos.']);
  expect(words('ex_peso_muerto_rumano')).toEqual(['Cadera atrás.', 'Subimos.']);
  expect(words('ex_peso_muerto')).toEqual(['Subimos.', 'Bajamos.']);
  expect(words('fx_Alternate_Hammer_Curl')).toEqual(['Subimos.', 'Bajamos.', 'Subimos.', 'Bajamos.']);
});

it('cada palabra empieza con su fase y dentro del ciclo', () => {
  for (const e of strength) {
    const { cycle } = rhythmOf(e.id);
    let last = -1;
    for (const c of cuesOf(e.id)) {
      expect(c.at, e.id).toBeGreaterThan(last);
      expect(c.at + c.seconds, e.id).toBeLessThanOrEqual(cycle + 1e-6);
      last = c.at;
    }
  }
});

it('todo ejercicio de repeticiones tiene palabras para sus fases o está excluido', () => {
  const missing = strength.filter((e) => !NO_CUES.has(e.id) && (unresolvedPhases(e.id).length || !words(e.id).length));
  expect(missing.map((e) => `${e.id}: ${unresolvedPhases(e.id).join(' / ')}`)).toEqual([]);
});

it('saltos, giros rápidos y movimientos de muchos pasos no llevan palabras', () => {
  for (const id of ['ex_burpees', 'fx_Star_Jump', 'fx_Russian_Twist', 'fx_Mountain_Climbers', 'ex_kettlebell_swing'])
    expect(words(id), id).toEqual([]);
  const ids = new Set(strength.map((e) => e.id));
  for (const id of NO_CUES) expect(ids.has(id), id).toBe(true);
});

it('dos fases seguidas no repiten la misma palabra', () => {
  for (const e of strength) {
    const w = words(e.id);
    for (let i = 1; i < w.length; i++) expect(w[i], `${e.id} ${w.join(' ')}`).not.toBe(w[i - 1]);
  }
});

it('cada palabra tiene su audio', () => {
  for (const w of CUE_WORDS) {
    const urls = clipsFor(w);
    expect(urls, w).toHaveLength(1);
    expect(existsSync(`public${urls![0]}`), w).toBe(true);
  }
});
