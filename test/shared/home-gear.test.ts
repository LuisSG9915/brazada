import { expect, it } from 'vitest';
import { howTo } from '../../src/shared/exercise-howto';
import {
  CHAIR_OK,
  NEEDS,
  availableWeights,
  heldPieces,
  missingFor,
  sameKg,
  type ResolvedGear,
} from '../../src/shared/home-gear';
import { LOAD } from '../../src/shared/starting-weight';
import { seededCatalog } from '../helpers/catalog';

const none = { fixed: [], adjustable: null };
const gear = (p: Partial<ResolvedGear> = {}): ResolvedGear => ({
  places: new Set(['casa', 'mancuernas']),
  bench: 'no',
  extras: [],
  dumbbells: none,
  kettlebells: none,
  ...p,
});
const w = (...fixed: [number, 1 | 2][]) => ({
  fixed: fixed.map(([kg, count]) => ({ kg, count })),
  adjustable: null,
});
const catalog = seededCatalog();

it('sin banco no hay press de banca y sí press en el piso', () => {
  expect(missingFor({ id: 'fx_Dumbbell_Bench_Press', place: 'mancuernas' }, gear())).toEqual(['banco']);
  expect(missingFor({ id: 'fx_Dumbbell_Floor_Press', place: 'mancuernas' }, gear())).toEqual([]);
});

it('el inclinable sirve como plano, no al revés', () => {
  expect(missingFor({ id: 'ex_aperturas', place: 'mancuernas' }, gear({ bench: 'inclinable' }))).toEqual([]);
  expect(missingFor({ id: 'ex_press_inclinado', place: 'mancuernas' }, gear({ bench: 'plano' }))).toEqual([
    'banco inclinable',
  ]);
});

it('sin mancuernas dice que faltan y no repite que falta el par', () => {
  const g = gear({ places: new Set(['casa']) });
  expect(missingFor({ id: 'fx_Dumbbell_Squat', place: 'mancuernas' }, g)).toEqual(['mancuernas']);
});

it('rueda, cajón y cuerda se piden aunque el ejercicio sea «de casa»', () => {
  expect(missingFor({ id: 'ex_rueda', place: 'casa' }, gear())).toEqual(['rueda abdominal']);
  expect(missingFor({ id: 'ex_salto_cajon', place: 'casa' }, gear({ extras: ['cajon'] }))).toEqual([]);
  expect(missingFor({ id: 'fx_Rope_Jumping', place: 'casa' }, gear())).toEqual(['cuerda']);
});

it('una sola de 12 no sirve para dos manos', () => {
  const g = gear({ dumbbells: w([5, 2], [12, 1]) });
  expect(availableWeights(g, 'mancuernas', 2)).toEqual([5]);
  expect(availableWeights(g, 'mancuernas', 1)).toEqual([5, 12]);
  const single = gear({ dumbbells: w([12, 1]) });
  expect(missingFor({ id: 'fx_Dumbbell_Squat', place: 'mancuernas' }, single)).toEqual([
    'un par de mancuernas del mismo peso',
  ]);
  expect(missingFor({ id: 'ex_remo_mancuerna', place: 'mancuernas' }, single)).toEqual([]);
});

it('distingue «sin capturar» de «ninguno sirve»', () => {
  expect(availableWeights(gear(), 'mancuernas', 2)).toBeUndefined();
  expect(availableWeights(gear({ dumbbells: w([12, 1]) }), 'mancuernas', 2)).toEqual([]);
  expect(availableWeights(gear({ dumbbells: w([12, 1]) }), 'barra', 1)).toBeUndefined();
});

it('une fijas y ajustables sin repetir', () => {
  const dumbbells = {
    fixed: [{ kg: 5, count: 2 as const }],
    adjustable: { min_kg: 4, max_kg: 8, step_kg: 2, count: 2 as const },
  };
  expect(availableWeights(gear({ dumbbells }), 'mancuernas', 2)).toEqual([4, 5, 6, 8]);
});

it('ajustables en libras: cada escalón cae en su número, sin acumular error', () => {
  const dumbbells = { fixed: [], adjustable: { min_kg: 2.27, max_kg: 22.68, step_kg: 2.27, count: 2 as const } };
  expect(availableWeights(gear({ dumbbells }), 'mancuernas', 2)).toEqual([
    2.27, 4.54, 6.8, 9.07, 11.34, 13.61, 15.88, 18.14, 20.41, 22.68,
  ]);
});

it('mismo peso con redondeo de libras', () => {
  expect(sameKg(9.07, 9.08)).toBe(true);
  expect(sameKg(9, 9.07)).toBe(false);
});

it('los curls alternos sostienen dos; lo desconocido, una', () => {
  expect(heldPieces('fx_Alternate_Hammer_Curl')).toBe(2);
  expect(heldPieces('mi_ejercicio')).toBe(1);
  for (const [id, l] of Object.entries(LOAD)) if (l.load === 'cada_una') expect(heldPieces(id), id).toBe(2);
});

it('cada ejercicio de casa declara el equipo que mencionan sus pasos', () => {
  const home = new Set(['casa', 'mancuernas', 'ligas', 'kettlebell', 'pelota']);
  // La mencionan como opción, no hace falta.
  const optional = new Set(['fx_Speed_Band_Overhead_Triceps', 'fx_Standing_Dumbbell_Calf_Raise']);
  const says = /\b(banco|caj[oó]n|escal[oó]n|la rueda|la cuerda|ancla|anclaje|poste|pelota|bal[oó]n)\b/i;
  const undeclared = catalog
    .filter((e) => home.has(e.place ?? '') && !optional.has(e.id))
    .filter((e) => says.test((howTo(e.id) ?? []).join(' ')) && !NEEDS[e.id] && !CHAIR_OK.has(e.id))
    .map((e) => e.id);
  expect(undeclared).toEqual([]);
});

it('lo declarado existe, no se contradice y dice que sirve una silla', () => {
  const ids = new Set(catalog.map((e) => e.id));
  for (const id of [...Object.keys(NEEDS), ...CHAIR_OK]) expect(ids.has(id), id).toBe(true);
  for (const id of CHAIR_OK) {
    expect(NEEDS[id], id).toBeUndefined();
    expect(howTo(id)!.join(' '), id).toMatch(/silla|mesa|mueble/i);
  }
});

it('la rotación externa con liga explica que no necesita anclaje', () => {
  expect(howTo('ex_rot_externa')!.join(' ')).toMatch(/con las dos manos/);
});

it('de un ejercicio propio no se dice que falte equipo', () => {
  expect(missingFor({ id: 'own-1', place: 'gimnasio' }, gear())).toEqual([]);
});
