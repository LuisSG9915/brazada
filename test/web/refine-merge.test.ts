import { it, expect } from 'vitest';
import type { EditItem } from '../../src/web/components/ItemEditor';
import { mentionsAmount, mergeRefined, correctionNeedsPhoto } from '../../src/web/refine-merge';
import { isUneditedCalibrated } from '../../src/worker/meals/calibration';

const mk = (o: Partial<EditItem>): EditItem => ({
  key: 'x',
  name_es: 'X',
  food_id: 'fx',
  grams: 100,
  base_grams: 100,
  ai_grams: 100,
  ai_confidence: 0.6,
  grams_source: 'foto',
  base_source: 'foto',
  per100: { kcal: 100 },
  ...o,
});
const pollo = mk({
  key: 'a',
  name_es: 'Pollo guisado',
  food_id: 'usda_172389',
  food_name: 'Muslo de pollo guisado',
  grams: 220,
  base_grams: 220,
  ai_grams: 220,
  ai_name: 'Pollo guisado',
  ai_food_id: 'usda_172389',
});
const aceite = mk({ key: 'b', name_es: 'Aceite', food_id: 'usda_171411', grams: 8, base_grams: 8, ai_grams: 8 });
const atun = (grams = 210) =>
  mk({
    key: 'n1',
    name_es: 'Atún a la mexicana',
    food_id: 'mx_atun_mexicana',
    food_name: 'Atún a la mexicana',
    grams,
    base_grams: grams,
    ai_grams: grams,
    ai_name: 'Atún a la mexicana',
    ai_food_id: 'mx_atun_mexicana',
  });

it('el platillo aclarado entra en el lugar del anterior y recuerda lo que la IA propuso primero', () => {
  const [r, ...rest] = mergeRefined([pollo], ['a'], [{ item: atun(), ref: 0 }], 'es atún');
  expect(rest).toEqual([]);
  expect(r).toMatchObject({
    key: 'a',
    name_es: 'Atún a la mexicana',
    food_id: 'mx_atun_mexicana',
    grams: 210,
    ai_name: 'Pollo guisado',
    ai_food_id: 'usda_172389',
  });
});

it('los gramos que tocó la persona se conservan si la aclaración no habla de cantidad', () => {
  const prev = { ...pollo, grams: 180, grams_source: 'persona' as const, grams_touched: true };
  expect(mergeRefined([prev], ['a'], [{ item: atun(), ref: 0 }], 'es atún')[0]).toMatchObject({
    food_id: 'mx_atun_mexicana',
    grams: 180,
    grams_source: 'persona',
    grams_touched: true,
  });
  expect(mergeRefined([prev], ['a'], [{ item: atun(150), ref: 0 }], 'es atún, eran 150 g')[0]).toMatchObject({
    food_id: 'mx_atun_mexicana',
    grams: 150,
  });
});

it('mismo nombre: conserva el alimento y toma los gramos nuevos', () => {
  const next = mk({
    key: 'n',
    name_es: 'pollo guisado',
    food_id: 'otro',
    grams: 150,
    base_grams: 150,
    ai_grams: 150,
    grams_source: 'persona',
    base_source: 'persona',
  });
  expect(mergeRefined([pollo], ['a'], [{ item: next, ref: 0 }], 'eran 150 g')[0]).toMatchObject({
    key: 'a',
    food_id: 'usda_172389',
    food_name: 'Muslo de pollo guisado',
    grams: 150,
    base_grams: 150,
    grams_source: 'persona',
  });
});

it('mismo nombre sin alimento: si ahora sí se encontró, se usa', () => {
  const prev = { ...pollo, food_id: null, per100: null, flag: 'sin_coincidencia' };
  const r = mergeRefined([prev], ['a'], [{ item: { ...pollo, key: 'n' }, ref: 0 }], 'sin piel')[0];
  expect(r.food_id).toBe('usda_172389');
  expect(r.flag).toBeUndefined();
});

it('un alimento elegido por la persona no se reemplaza aunque la IA lo renombre', () => {
  const prev = { ...pollo, name_es: 'Atún en agua drenado', food_id: 'usda_173709', food_picked: true };
  expect(
    mergeRefined(
      [prev],
      ['a'],
      [{ item: mk({ key: 'n', name_es: 'Pescado guisado', food_id: 'z' }), ref: 0 }],
      'sin aceite',
    )[0],
  ).toMatchObject({ name_es: 'Atún en agua drenado', food_id: 'usda_173709', food_picked: true });
});

it('lo que la IA ya no devuelve se quita, salvo lo que la persona eligió, ajustó o es receta', () => {
  const receta = mk({ key: 'r', name_es: 'Mi salsa', food_id: null, recipe_id: 'rec1' });
  const ajustado = { ...aceite, key: 'c', grams_touched: true };
  const elegido = { ...aceite, key: 'd', food_picked: true };
  const r = mergeRefined(
    [pollo, aceite, ajustado, elegido, receta],
    ['a', 'b', 'c', 'd', 'r'],
    [{ item: atun(), ref: 0 }],
    'es atún, sin aceite',
  );
  expect(r.map((i) => i.key)).toEqual(['a', 'c', 'd', 'r']);
});

it('un alimento que no se envió a la IA se conserva', () => {
  expect(mergeRefined([pollo, aceite], ['a'], [{ item: atun(), ref: 0 }], 'es atún').map((i) => i.key)).toEqual([
    'a',
    'b',
  ]);
});

it('lo nuevo se agrega al final', () => {
  const tortilla = mk({ key: 't', name_es: 'Tortilla de maíz' });
  expect(
    mergeRefined(
      [pollo],
      ['a'],
      [
        { item: tortilla, ref: null },
        { item: { ...pollo, key: 'n' }, ref: 0 },
      ],
      'y 2 tortillas',
    ).map((i) => i.key),
  ).toEqual(['a', 't']);
});

it('sin ref se empareja por nombre, cada previo una sola vez', () => {
  const t = (key: string, grams: number) => mk({ key, name_es: 'Tortilla', grams, base_grams: grams });
  const r = mergeRefined(
    [t('t1', 30), t('t2', 60)],
    ['t1', 't2'],
    [{ item: t('n1', 30) }, { item: t('n2', 60) }],
    'es atún',
  );
  expect(r.map((i) => [i.key, i.grams])).toEqual([
    ['t1', 30],
    ['t2', 60],
  ]);
});

it('un ref repetido o fuera de rango cuenta como nuevo', () => {
  const r = mergeRefined(
    [pollo],
    ['a'],
    [
      { item: atun(), ref: 0 },
      { item: mk({ key: 'n2', name_es: 'Arroz' }), ref: 0 },
      { item: mk({ key: 'n3', name_es: 'Frijol' }), ref: 9 },
    ],
    'es atún',
  );
  expect(r.map((i) => i.key)).toEqual(['a', 'n2', 'n3']);
});

it('mentionsAmount reconoce cantidades', () => {
  for (const t of ['eran 150 g', '2 tortillas', 'la mitad', 'medio plato', 'el doble', 'dos tacos'])
    expect(mentionsAmount(t), t).toBe(true);
  for (const t of ['es atún', 'sin aceite', 'es atún, nada más']) expect(mentionsAmount(t), t).toBe(false);
});

it('si la IA devolvió los mismos gramos que se le enviaron, quedan los de la pantalla', () => {
  // 48 g ya traían el factor 0.8; el servidor lo aplica otra vez a los 48 devueltos.
  const prev = mk({ key: 'a', name_es: 'Tortilla', grams: 48, base_grams: 48, ai_grams: 60, cal_factor: 0.8 });
  const eco = mk({ key: 'n', name_es: 'Tortilla', grams: 38, base_grams: 38, ai_grams: 48, cal_factor: 0.8 });
  expect(mergeRefined([prev], ['a'], [{ item: eco, ref: 0 }], 'sin aceite')[0]).toMatchObject({
    grams: 48,
    base_grams: 48,
    ai_grams: 60,
  });
  // Mencionar la cantidad de otro alimento tampoco cambia los gramos que tocó la persona.
  const tocado = { ...prev, grams_touched: true, grams_source: 'persona' as const };
  expect(mergeRefined([tocado], ['a'], [{ item: eco, ref: 0 }], 'y 2 tacos')[0]).toMatchObject({
    grams: 48,
    grams_source: 'persona',
  });
});

it('un peso escrito en la aclaración cierra la estimación aunque coincida', () => {
  const next = mk({
    key: 'n',
    name_es: 'Pollo guisado',
    grams: 220,
    base_grams: 220,
    ai_grams: 220,
    grams_source: 'persona',
    base_source: 'persona',
  });
  expect(mergeRefined([pollo], ['a'], [{ item: next, ref: 0 }], 'sí eran 220 g')[0].grams_source).toBe('persona');
});

it('una cantidad relativa no aplica dos veces el factor aprendido', () => {
  // En pantalla hay 48 g (60 × 0.8). La IA devuelve 24 y el servidor le aplica el factor otra vez: 19.
  const prev = mk({ key: 'a', name_es: 'Tortilla', grams: 48, base_grams: 48, ai_grams: 60, cal_factor: 0.8 });
  const next = mk({ key: 'n', name_es: 'Tortilla', grams: 19.2, base_grams: 19.2, ai_grams: 24, cal_factor: 0.8 });
  const [r] = mergeRefined([prev], ['a'], [{ item: next, ref: 0 }], 'la mitad');
  expect(r).toMatchObject({ grams: 24, base_grams: 24, ai_grams: 30, cal_factor: 0.8 });
  // No es una corrección de la persona: no debe contar como muestra.
  expect(isUneditedCalibrated(r.grams, r.ai_grams!, r.cal_factor!)).toBe(true);
});

it('gramos escritos por la persona: la mitad es la mitad, aunque haya un factor', () => {
  const prev = mk({
    key: 'a',
    name_es: 'Arroz',
    grams: 180,
    base_grams: 150,
    ai_grams: 150,
    grams_source: 'persona',
    grams_touched: true,
  });
  const next = mk({ key: 'n', name_es: 'Arroz blanco', grams: 108, base_grams: 108, ai_grams: 90, cal_factor: 1.2 });
  expect(mergeRefined([prev], ['a'], [{ item: next, ref: 0 }], 'la mitad')[0]).toMatchObject({
    grams: 90,
    base_grams: 90,
    cal_factor: null,
  });
});

it('si la aclaración cambia el alimento, vale el factor del nuevo', () => {
  const next = { ...atun(168), ai_grams: 210, cal_factor: 0.8 };
  expect(mergeRefined([pollo], ['a'], [{ item: next, ref: 0 }], 'es atún')[0]).toMatchObject({
    grams: 168,
    ai_grams: 210,
    cal_factor: 0.8,
  });
});

it('el aviso de gramos se calcula con los gramos que quedan', () => {
  const prev = mk({ key: 'a', grams: 48, base_grams: 48, ai_grams: 60, cal_factor: 0.8 });
  const bajo = mk({ key: 'n', grams: 1, base_grams: 1, ai_grams: 1.2, cal_factor: 0.8, flag: 'gramos_fuera_de_rango' });
  expect(mergeRefined([prev], ['a'], [{ item: bajo, ref: 0 }], 'casi nada, la mitad')[0]).toMatchObject({
    grams: 1.2,
    flag: undefined,
  });
});

const touched = (key: string, name_es: string, grams = 180) =>
  mk({
    key,
    name_es,
    food_id: `f_${key}`,
    grams,
    base_grams: grams,
    ai_grams: 120,
    grams_source: 'persona',
    grams_touched: true,
  });
const back = (p: EditItem, grams: number, ref: number) => ({
  item: {
    ...p,
    key: `n_${p.key}`,
    grams,
    base_grams: grams,
    ai_grams: grams,
    grams_source: 'foto' as const,
    grams_touched: undefined,
  },
  ref,
});

it.each([
  ['y 2 tortillas', [180, 180]],
  ['es atún y 2 tortillas', [180, 180]],
  ['y un cuarto de pan', [180, 180]],
  ['y media tortilla', [180, 180]],
  ['eran un cuarto de taza', [90, 90]],
  ['medio plato', [90, 90]],
  ['la mitad del arroz', [90, 180]],
  ['el arroz eran 1.5 tazas', [90, 180]],
  ['el arroz está bien, eran 90 g de frijoles', [180, 90]],
  ['la mitad', [90, 90]],
  ['eran como 90 g', [90, 90]],
])('"%s" solo cambia los gramos ajustados de lo que nombra', (correction, expected) => {
  const arroz = touched('a', 'Arroz');
  const frijol = touched('b', 'Frijoles');
  const r = mergeRefined([arroz, frijol], ['a', 'b'], [back(arroz, 90, 0), back(frijol, 90, 1)], correction);
  expect(r.map((i) => i.grams)).toEqual(expected);
});

it('si corrige el platillo y su cantidad, los demás ajustados no cambian', () => {
  const prev = touched('a', 'Pollo guisado');
  const arroz = touched('b', 'Arroz');
  const r = mergeRefined(
    [prev, arroz],
    ['a', 'b'],
    [{ item: atun(150), ref: 0 }, back(arroz, 90, 1)],
    'es atún, eran 150 g',
  );
  expect(r.map((i) => i.grams)).toEqual([150, 180]);
});

it('"sin aceite" lo quita tras tocar Menos o Más, pero no si la persona escribió sus gramos', () => {
  const run = (grams_source: 'ajuste' | 'persona') =>
    mergeRefined(
      [pollo, { ...aceite, grams_source, grams_touched: true }],
      ['a', 'b'],
      [{ item: { ...pollo, key: 'n' }, ref: 0 }],
      'sin aceite',
    ).map((i) => i.key);
  expect(run('ajuste')).toEqual(['a']);
  expect(run('persona')).toEqual(['a', 'b']);
});

it('un alimento agregado a mano no guarda una estimación de la IA', () => {
  const manual = mk({
    key: 'm',
    name_es: 'Yogurt',
    grams: 100,
    base_grams: 100,
    ai_grams: null,
    ai_confidence: null,
    grams_source: 'persona',
    base_source: 'persona',
    food_picked: true,
    grams_touched: true,
  });
  const [r] = mergeRefined([manual], ['m'], [back(manual, 200, 0)], 'fue el doble');
  expect(r).toMatchObject({ grams: 200, ai_grams: null, cal_factor: null });
  expect(mergeRefined([r], ['m'], [back(r, 400, 0)], 'el doble')[0]).toMatchObject({ grams: 400, ai_grams: null });
});

it('correctionNeedsPhoto: solo cantidades/tamaño no piden la foto', () => {
  // Correcciones de cantidad sobre lo ya listado: la foto no aporta nada.
  for (const c of [
    'la mitad',
    'mitad',
    'eran 200 g',
    'son 150 gramos',
    'más grande',
    'menos',
    'fue el doble',
    'la mitad del arroz',
  ]) {
    expect(correctionNeedsPhoto(c, ['Pollo guisado', 'Arroz']), c).toBe(false);
  }
  // Nombran un alimento que no está en la lista: la foto ayuda a estimar o re-identificar.
  for (const c of ['es atún', 'y 2 tortillas', 'también jugo de naranja', 'no es pollo, es pavo']) {
    expect(correctionNeedsPhoto(c, ['Pollo guisado', 'Arroz']), c).toBe(true);
  }
  // Un alimento que sí está en la lista, aunque se nombre, es cantidad: no hace falta la foto.
  expect(correctionNeedsPhoto('más arroz', ['Pollo guisado', 'Arroz'])).toBe(false);
  expect(correctionNeedsPhoto('sin aceite', ['Pollo guisado'])).toBe(true); // 'aceite' nombra alimento
});
