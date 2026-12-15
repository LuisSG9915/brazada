import { describe, it, expect } from 'vitest';
import { comboFoodSignature, detectComboSuggestions, type LoggedMeal } from '../../src/shared/combos';

const mkMeal = (
  id: string,
  slot: string,
  eaten_at: string,
  items: { food_id: string | null; recipe_id?: string | null; name_es: string; grams: number }[],
): LoggedMeal => ({ id, slot, eaten_at, items });

describe('detectComboSuggestions', () => {
  it('detecta combinaciones de 2 a 4 alimentos registradas >= 3 veces en el mismo horario', () => {
    const meals: LoggedMeal[] = [
      mkMeal('m1', 'desayuno', '2026-12-01T08:00:00Z', [
        { food_id: 'f_huevo', name_es: 'Huevo entero', grams: 120 },
        { food_id: 'f_tortilla', name_es: 'Tortilla de maíz', grams: 60 },
      ]),
      mkMeal('m2', 'desayuno', '2026-12-03T08:15:00Z', [
        { food_id: 'f_tortilla', name_es: 'Tortilla de maíz', grams: 90 },
        { food_id: 'f_huevo', name_es: 'Huevo entero', grams: 150 },
      ]),
      mkMeal('m3', 'desayuno', '2026-12-05T08:05:00Z', [
        { food_id: 'f_huevo', name_es: 'Huevo entero', grams: 180 },
        { food_id: 'f_tortilla', name_es: 'Tortilla de maíz', grams: 60 },
      ]),
      // Solo 2 veces en cena -> no debe sugerirse
      mkMeal('m4', 'cena', '2026-12-02T21:00:00Z', [
        { food_id: 'f_atun', name_es: 'Atún en agua', grams: 140 },
        { food_id: 'f_galleta', name_es: 'Galleta salada', grams: 30 },
      ]),
      mkMeal('m5', 'cena', '2026-12-04T21:00:00Z', [
        { food_id: 'f_atun', name_es: 'Atún en agua', grams: 140 },
        { food_id: 'f_galleta', name_es: 'Galleta salada', grams: 30 },
      ]),
    ];

    const res = detectComboSuggestions({ meals, existingRecipes: [] });
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      slot: 'desayuno',
      count: 3,
      last_eaten_at: '2026-12-05T08:05:00Z',
      suggested_name: 'Huevo entero + Tortilla de maíz',
    });
    // Mediana de gramos: huevo [120,150,180] -> 150; tortilla [60,60,90] -> 60
    expect(res[0].items).toEqual([
      { food_id: 'f_huevo', name_es: 'Huevo entero', grams: 150 },
      { food_id: 'f_tortilla', name_es: 'Tortilla de maíz', grams: 60 },
    ]);
  });

  it('excluye combinaciones que ya existen como receta o combo guardado', () => {
    const meals: LoggedMeal[] = [1, 2, 3, 4].map((n) =>
      mkMeal(`m${n}`, 'post_entreno', `2026-12-0${n}T10:00:00Z`, [
        { food_id: 'f_platano', name_es: 'Plátano', grams: 120 },
        { food_id: 'f_yogurt', name_es: 'Yogurt griego', grams: 150 },
      ]),
    );

    const res = detectComboSuggestions({
      meals,
      existingRecipes: [
        { id: 'r1', name: 'Mi post-entreno', is_combo: 1, food_ids: ['f_yogurt', 'f_platano'] },
      ],
    });
    expect(res).toEqual([]);
  });

  it('ignora comidas con 1 solo alimento, >4 alimentos, o que ya incluyen una receta', () => {
    const meals: LoggedMeal[] = [
      // 1 solo alimento repetido 4 veces
      ...[1, 2, 3, 4].map((n) =>
        mkMeal(`one_${n}`, 'colacion_am', `2026-12-0${n}T11:00:00Z`, [
          { food_id: 'f_manzana', name_es: 'Manzana', grams: 180 },
        ]),
      ),
      // 5 alimentos distintos repetidos 3 veces
      ...[1, 2, 3].map((n) =>
        mkMeal(`five_${n}`, 'comida', `2026-12-0${n}T14:00:00Z`, [
          { food_id: 'f1', name_es: 'Pollo', grams: 150 },
          { food_id: 'f2', name_es: 'Arroz', grams: 120 },
          { food_id: 'f3', name_es: 'Frijoles', grams: 100 },
          { food_id: 'f4', name_es: 'Aguacate', grams: 50 },
          { food_id: 'f5', name_es: 'Tortilla', grams: 60 },
        ]),
      ),
      // Comida que incluye una receta
      ...[1, 2, 3].map((n) =>
        mkMeal(`rec_${n}`, 'comida', `2026-12-0${n}T15:00:00Z`, [
          { food_id: null, recipe_id: 'r_chilaquiles', name_es: 'Chilaquiles', grams: 250 },
          { food_id: 'f_huevo', name_es: 'Huevo', grams: 100 },
        ]),
      ),
    ];

    expect(detectComboSuggestions({ meals, existingRecipes: [] })).toEqual([]);
  });

  it('separa por horario: 2 veces en desayuno + 2 veces en cena no suma 4', () => {
    const meals: LoggedMeal[] = [
      mkMeal('d1', 'desayuno', '2026-12-01T08:00:00Z', [
        { food_id: 'f_pan', name_es: 'Pan integral', grams: 60 },
        { food_id: 'f_queso', name_es: 'Queso panela', grams: 80 },
      ]),
      mkMeal('d2', 'desayuno', '2026-12-02T08:00:00Z', [
        { food_id: 'f_pan', name_es: 'Pan integral', grams: 60 },
        { food_id: 'f_queso', name_es: 'Queso panela', grams: 80 },
      ]),
      mkMeal('c1', 'cena', '2026-12-03T20:00:00Z', [
        { food_id: 'f_pan', name_es: 'Pan integral', grams: 60 },
        { food_id: 'f_queso', name_es: 'Queso panela', grams: 80 },
      ]),
      mkMeal('c2', 'cena', '2026-12-04T20:00:00Z', [
        { food_id: 'f_pan', name_es: 'Pan integral', grams: 60 },
        { food_id: 'f_queso', name_es: 'Queso panela', grams: 80 },
      ]),
    ];
    expect(detectComboSuggestions({ meals, existingRecipes: [] })).toEqual([]);
  });

  it('ordena de forma determinista por frecuencia y luego por fecha más reciente', () => {
    const meals: LoggedMeal[] = [
      // Combo A: 3 veces, última el 2026-12-03
      ...[1, 2, 3].map((n) =>
        mkMeal(`a${n}`, 'desayuno', `2026-12-0${n}T08:00:00Z`, [
          { food_id: 'f_avena', name_es: 'Avena', grams: 60 },
          { food_id: 'f_leche', name_es: 'Leche', grams: 240 },
        ]),
      ),
      // Combo B: 4 veces, última el 2026-12-04
      ...[1, 2, 3, 4].map((n) =>
        mkMeal(`b${n}`, 'post_entreno', `2026-12-0${n}T10:00:00Z`, [
          { food_id: 'f_platano', name_es: 'Plátano', grams: 120 },
          { food_id: 'f_yogurt', name_es: 'Yogurt griego', grams: 150 },
          { food_id: 'f_miel', name_es: 'Miel de abeja', grams: 15 },
        ]),
      ),
      // Combo C: 3 veces, última el 2026-12-09 (más reciente que A)
      ...[7, 8, 9].map((n) =>
        mkMeal(`c${n}`, 'cena', `2026-12-0${n}T20:00:00Z`, [
          { food_id: 'f_pollo', name_es: 'Pechuga de pollo', grams: 150 },
          { food_id: 'f_arroz', name_es: 'Arroz blanco', grams: 120 },
        ]),
      ),
    ];

    const res = detectComboSuggestions({ meals, existingRecipes: [] });
    expect(res.map((r) => [r.slot, r.count])).toEqual([
      ['post_entreno', 4],
      ['cena', 3],
      ['desayuno', 3],
    ]);
    expect(comboFoodSignature(['f_leche', 'f_avena', 'f_leche'])).toBe('f_avena|f_leche');
  });
});
