import { it, expect } from 'vitest';
import type { EditItem } from '../../src/web/components/ItemEditor';
import { mentionsAmount, mergeRefined } from '../../src/web/refine-merge';

const mk = (o: Partial<EditItem>): EditItem => ({
  key: 'x', name_es: 'X', food_id: 'fx', grams: 100, base_grams: 100, ai_grams: 100, ai_confidence: 0.6,
  grams_source: 'foto', base_source: 'foto', per100: { kcal: 100 }, ...o,
});
const pollo = mk({ key: 'a', name_es: 'Pollo guisado', food_id: 'usda_172389', food_name: 'Muslo de pollo guisado', grams: 220, base_grams: 220, ai_grams: 220,
  ai_name: 'Pollo guisado', ai_food_id: 'usda_172389' });
const aceite = mk({ key: 'b', name_es: 'Aceite', food_id: 'usda_171411', grams: 8, base_grams: 8, ai_grams: 8 });
const atun = (grams = 210) => mk({ key: 'n1', name_es: 'Atún a la mexicana', food_id: 'mx_atun_mexicana', food_name: 'Atún a la mexicana', grams, base_grams: grams, ai_grams: grams,
  ai_name: 'Atún a la mexicana', ai_food_id: 'mx_atun_mexicana' });

it('el platillo aclarado entra en el lugar del anterior y recuerda lo que la IA propuso primero', () => {
  const [r, ...rest] = mergeRefined([pollo], ['a'], [{ item: atun(), ref: 0 }], 'es atún');
  expect(rest).toEqual([]);
  expect(r).toMatchObject({ key: 'a', name_es: 'Atún a la mexicana', food_id: 'mx_atun_mexicana', grams: 210, ai_name: 'Pollo guisado', ai_food_id: 'usda_172389' });
});

it('los gramos que tocó la persona se conservan si la aclaración no habla de cantidad', () => {
  const prev = { ...pollo, grams: 180, grams_source: 'persona' as const, grams_touched: true };
  expect(mergeRefined([prev], ['a'], [{ item: atun(), ref: 0 }], 'es atún')[0])
    .toMatchObject({ food_id: 'mx_atun_mexicana', grams: 180, grams_source: 'persona', grams_touched: true });
  expect(mergeRefined([prev], ['a'], [{ item: atun(150), ref: 0 }], 'es atún, eran 150 g')[0])
    .toMatchObject({ food_id: 'mx_atun_mexicana', grams: 150 });
});

it('mismo nombre: conserva el alimento y toma los gramos nuevos', () => {
  const next = mk({ key: 'n', name_es: 'pollo guisado', food_id: 'otro', grams: 150, base_grams: 150, ai_grams: 150, grams_source: 'persona', base_source: 'persona' });
  expect(mergeRefined([pollo], ['a'], [{ item: next, ref: 0 }], 'eran 150 g')[0])
    .toMatchObject({ key: 'a', food_id: 'usda_172389', food_name: 'Muslo de pollo guisado', grams: 150, base_grams: 150, grams_source: 'persona' });
});

it('mismo nombre sin alimento: si ahora sí se encontró, se usa', () => {
  const prev = { ...pollo, food_id: null, per100: null, flag: 'sin_coincidencia' };
  const r = mergeRefined([prev], ['a'], [{ item: { ...pollo, key: 'n' }, ref: 0 }], 'sin piel')[0];
  expect(r.food_id).toBe('usda_172389');
  expect(r.flag).toBeUndefined();
});

it('un alimento elegido por la persona no se reemplaza aunque la IA lo renombre', () => {
  const prev = { ...pollo, name_es: 'Atún en agua drenado', food_id: 'usda_173709', food_picked: true };
  expect(mergeRefined([prev], ['a'], [{ item: mk({ key: 'n', name_es: 'Pescado guisado', food_id: 'z' }), ref: 0 }], 'sin aceite')[0])
    .toMatchObject({ name_es: 'Atún en agua drenado', food_id: 'usda_173709', food_picked: true });
});

it('lo que la IA ya no devuelve se quita, salvo lo que la persona eligió, ajustó o es receta', () => {
  const receta = mk({ key: 'r', name_es: 'Mi salsa', food_id: null, recipe_id: 'rec1' });
  const ajustado = { ...aceite, key: 'c', grams_touched: true };
  const elegido = { ...aceite, key: 'd', food_picked: true };
  const r = mergeRefined([pollo, aceite, ajustado, elegido, receta], ['a', 'b', 'c', 'd', 'r'], [{ item: atun(), ref: 0 }], 'es atún, sin aceite');
  expect(r.map((i) => i.key)).toEqual(['a', 'c', 'd', 'r']);
});

it('un alimento que no se envió a la IA se conserva', () => {
  expect(mergeRefined([pollo, aceite], ['a'], [{ item: atun(), ref: 0 }], 'es atún').map((i) => i.key)).toEqual(['a', 'b']);
});

it('lo nuevo se agrega al final', () => {
  const tortilla = mk({ key: 't', name_es: 'Tortilla de maíz' });
  expect(mergeRefined([pollo], ['a'], [{ item: tortilla, ref: null }, { item: { ...pollo, key: 'n' }, ref: 0 }], 'y 2 tortillas').map((i) => i.key)).toEqual(['a', 't']);
});

it('sin ref se empareja por nombre, cada previo una sola vez', () => {
  const t = (key: string, grams: number) => mk({ key, name_es: 'Tortilla', grams, base_grams: grams });
  const r = mergeRefined([t('t1', 30), t('t2', 60)], ['t1', 't2'], [{ item: t('n1', 30) }, { item: t('n2', 60) }], 'es atún');
  expect(r.map((i) => [i.key, i.grams])).toEqual([['t1', 30], ['t2', 60]]);
});

it('un ref repetido o fuera de rango cuenta como nuevo', () => {
  const r = mergeRefined([pollo], ['a'], [{ item: atun(), ref: 0 }, { item: mk({ key: 'n2', name_es: 'Arroz' }), ref: 0 }, { item: mk({ key: 'n3', name_es: 'Frijol' }), ref: 9 }], 'es atún');
  expect(r.map((i) => i.key)).toEqual(['a', 'n2', 'n3']);
});

it('mentionsAmount reconoce cantidades', () => {
  for (const t of ['eran 150 g', '2 tortillas', 'la mitad', 'medio plato', 'el doble', 'dos tacos']) expect(mentionsAmount(t), t).toBe(true);
  for (const t of ['es atún', 'sin aceite', 'es atún, nada más']) expect(mentionsAmount(t), t).toBe(false);
});

it('si la IA devolvió los mismos gramos que se le enviaron, quedan los de la pantalla', () => {
  // 48 g ya traían el factor 0.8; el servidor lo aplica otra vez a los 48 devueltos.
  const prev = mk({ key: 'a', name_es: 'Tortilla', grams: 48, base_grams: 48, ai_grams: 60, cal_factor: 0.8 });
  const eco = mk({ key: 'n', name_es: 'Tortilla', grams: 38, base_grams: 38, ai_grams: 48, cal_factor: 0.8 });
  expect(mergeRefined([prev], ['a'], [{ item: eco, ref: 0 }], 'sin aceite')[0]).toMatchObject({ grams: 48, base_grams: 48, ai_grams: 60 });
  // Mencionar la cantidad de otro alimento tampoco cambia los gramos que tocó la persona.
  const tocado = { ...prev, grams_touched: true, grams_source: 'persona' as const };
  expect(mergeRefined([tocado], ['a'], [{ item: eco, ref: 0 }], 'y 2 tacos')[0]).toMatchObject({ grams: 48, grams_source: 'persona' });
});

it('un peso escrito en la aclaración cierra la estimación aunque coincida', () => {
  const next = mk({ key: 'n', name_es: 'Pollo guisado', grams: 220, base_grams: 220, ai_grams: 220, grams_source: 'persona', base_source: 'persona' });
  expect(mergeRefined([pollo], ['a'], [{ item: next, ref: 0 }], 'sí eran 220 g')[0].grams_source).toBe('persona');
});
