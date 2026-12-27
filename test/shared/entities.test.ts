import { describe, it, expect } from 'vitest';
import {
  isIsoDateTime,
  mealSchema,
  mealItemSchema,
  waterLogSchema,
  workoutSchema,
  swimSetSchema,
  gymSetSchema,
  wellnessSchema,
  bodyMetricSchema,
  profileSchema,
} from '../../src/shared/entities';

const ISO = '2026-12-09T12:00:00.000Z';

describe('isIsoDateTime y validación de fechas', () => {
  it('acepta timestamps ISO-8601 reales con Z u offset', () => {
    expect(isIsoDateTime('2026-12-09T12:00:00Z')).toBe(true);
    expect(isIsoDateTime('2026-12-09T12:00:00.123Z')).toBe(true);
    expect(isIsoDateTime('2026-12-08T23:40:00-06:00')).toBe(true);
    expect(isIsoDateTime('2024-02-29T00:00:00+02:00')).toBe(true);
  });

  it('rechaza fechas imposibles, texto arbitrario o sin zona horaria', () => {
    expect(isIsoDateTime('2026-02-31T12:00:00Z')).toBe(false);
    expect(isIsoDateTime('2026-02-29T12:00:00Z')).toBe(false);
    expect(isIsoDateTime('2026-99-99T99:99:99Z')).toBe(false);
    expect(isIsoDateTime('2026-12-09Tbasura')).toBe(false);
    expect(isIsoDateTime('2026-12-09T12:00:00')).toBe(false);
    expect(isIsoDateTime('2026-12-09')).toBe(false);
  });

  it('rechaza fechas calendario imposibles como 2026-02-31 en schemas con date', () => {
    expect(
      waterLogSchema.safeParse({ id: 'w1', local_date: '2026-02-31', ml: 250, logged_at: ISO, updated_at: ISO })
        .success,
    ).toBe(false);
    expect(wellnessSchema.safeParse({ local_date: '2026-02-29', updated_at: ISO }).success).toBe(false);
    expect(wellnessSchema.safeParse({ local_date: '2024-02-29', updated_at: ISO }).success).toBe(true);
    expect(profileSchema.safeParse({ birth_date: '1991-02-30', updated_at: ISO }).success).toBe(false);
  });
});

describe('wellnessSchema fases de sueño y límites', () => {
  const validStages = JSON.stringify([
    ['light', '2026-12-09T06:00:00Z', '2026-12-09T07:00:00Z'],
    ['deep', '2026-12-09T07:00:00Z', '2026-12-09T08:15:00Z'],
    ['rem', '2026-12-09T08:15:00Z', '2026-12-09T09:00:00Z'],
    ['awake', '2026-12-09T09:00:00Z', '2026-12-09T09:05:00Z'],
  ]);

  it('acepta las 6 columnas de fases de sueño válidas', () => {
    const r = wellnessSchema.safeParse({
      local_date: '2026-12-09',
      deep_min: 75,
      rem_min: 45,
      light_min: 60,
      awake_min: 5,
      awakenings: 1,
      sleep_stages: validStages,
      updated_at: ISO,
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data).toMatchObject({
        deep_min: 75,
        rem_min: 45,
        light_min: 60,
        awake_min: 5,
        awakenings: 1,
        sleep_stages: validStages,
      });
    }
  });

  it('rechaza minutos, despertares, sleep_stages y pain_regions fuera de límite', () => {
    expect(wellnessSchema.safeParse({ local_date: '2026-12-09', deep_min: -1, updated_at: ISO }).success).toBe(false);
    expect(wellnessSchema.safeParse({ local_date: '2026-12-09', rem_min: 1441, updated_at: ISO }).success).toBe(false);
    expect(wellnessSchema.safeParse({ local_date: '2026-12-09', light_min: 12.5, updated_at: ISO }).success).toBe(
      false,
    );
    expect(wellnessSchema.safeParse({ local_date: '2026-12-09', awake_min: 1500, updated_at: ISO }).success).toBe(
      false,
    );
    expect(wellnessSchema.safeParse({ local_date: '2026-12-09', awakenings: 201, updated_at: ISO }).success).toBe(
      false,
    );
    expect(
      wellnessSchema.safeParse({ local_date: '2026-12-09', sleep_stages: 'no-es-json', updated_at: ISO }).success,
    ).toBe(false);
    expect(
      wellnessSchema.safeParse({
        local_date: '2026-12-09',
        sleep_stages: JSON.stringify([['nap', ISO, ISO]]),
        updated_at: ISO,
      }).success,
    ).toBe(false);
    expect(
      wellnessSchema.safeParse({
        local_date: '2026-12-09',
        sleep_stages: JSON.stringify([['deep', '2026-02-31T00:00:00Z', ISO]]),
        updated_at: ISO,
      }).success,
    ).toBe(false);
    expect(
      wellnessSchema.safeParse({ local_date: '2026-12-09', pain_regions: 'x'.repeat(2001), updated_at: ISO }).success,
    ).toBe(false);
  });
});

describe('mealItemSchema exclusividad food_id / recipe_id', () => {
  const base = { id: 'i1', meal_id: 'm1', grams: 100, updated_at: ISO };

  it('exige exactamente uno de food_id o recipe_id (XOR)', () => {
    expect(mealItemSchema.safeParse({ ...base, food_id: 'f1', recipe_id: null }).success).toBe(true);
    expect(mealItemSchema.safeParse({ ...base, food_id: null, recipe_id: 'r1' }).success).toBe(true);
    expect(mealItemSchema.safeParse({ ...base, food_id: null, recipe_id: null }).success).toBe(false);
    expect(mealItemSchema.safeParse({ ...base, food_id: 'f1', recipe_id: 'r1' }).success).toBe(false);
  });
});

describe('cotas numéricas y longitudes máximas', () => {
  it('waterLogSchema.ml', () => {
    expect(
      waterLogSchema.safeParse({ id: 'w1', local_date: '2026-12-09', ml: 0, logged_at: ISO, updated_at: ISO }).success,
    ).toBe(false);
    expect(
      waterLogSchema.safeParse({ id: 'w1', local_date: '2026-12-09', ml: -250, logged_at: ISO, updated_at: ISO })
        .success,
    ).toBe(false);
    expect(
      waterLogSchema.safeParse({ id: 'w1', local_date: '2026-12-09', ml: 10_001, logged_at: ISO, updated_at: ISO })
        .success,
    ).toBe(false);
    expect(
      waterLogSchema.safeParse({ id: 'w1', local_date: '2026-12-09', ml: 500, logged_at: ISO, updated_at: ISO })
        .success,
    ).toBe(true);
  });

  it('workoutSchema.duration_min y notes', () => {
    const base = { id: 'wo1', local_date: '2026-12-09', kind: 'swim', updated_at: ISO };
    expect(workoutSchema.safeParse({ ...base, duration_min: 0 }).success).toBe(false);
    expect(workoutSchema.safeParse({ ...base, duration_min: -10 }).success).toBe(false);
    expect(workoutSchema.safeParse({ ...base, duration_min: 1441 }).success).toBe(false);
    expect(workoutSchema.safeParse({ ...base, duration_min: 60, notes: 'a'.repeat(2001) }).success).toBe(false);
    expect(workoutSchema.safeParse({ ...base, duration_min: 60, notes: 'Buena sesión' }).success).toBe(true);
  });

  it('bodyMetricSchema.weight_kg y waist_cm', () => {
    const base = { id: 'b1', local_date: '2026-12-09', updated_at: ISO };
    expect(bodyMetricSchema.safeParse({ ...base, weight_kg: 19 }).success).toBe(false);
    expect(bodyMetricSchema.safeParse({ ...base, weight_kg: 401 }).success).toBe(false);
    expect(bodyMetricSchema.safeParse({ ...base, waist_cm: 20 }).success).toBe(false);
    expect(bodyMetricSchema.safeParse({ ...base, weight_kg: 75.5, waist_cm: 82 }).success).toBe(true);
  });

  it('profileSchema: movement_profile acepta perfiles válidos o ausencia', () => {
    expect(profileSchema.safeParse({ movement_profile: 'gym', updated_at: ISO }).success).toBe(true);
    expect(profileSchema.safeParse({ movement_profile: 'atleta', updated_at: ISO }).success).toBe(false);
    expect(profileSchema.safeParse({ updated_at: ISO }).success).toBe(true);
  });

  it('profileSchema: height_cm, protein_g_per_kg, pool_length_m > 0', () => {
    expect(profileSchema.safeParse({ height_cm: 40, updated_at: ISO }).success).toBe(false);
    expect(profileSchema.safeParse({ height_cm: 270, updated_at: ISO }).success).toBe(false);
    expect(profileSchema.safeParse({ protein_g_per_kg: 0.4, updated_at: ISO }).success).toBe(false);
    expect(profileSchema.safeParse({ protein_g_per_kg: 4.5, updated_at: ISO }).success).toBe(false);
    expect(profileSchema.safeParse({ pool_length_m: 0, updated_at: ISO }).success).toBe(false);
    expect(profileSchema.safeParse({ pool_length_m: -25, updated_at: ISO }).success).toBe(false);
    expect(
      profileSchema.safeParse({ height_cm: 178, protein_g_per_kg: 1.8, pool_length_m: 25, updated_at: ISO }).success,
    ).toBe(true);
  });

  it('swimSetSchema, gymSetSchema y mealSchema.raw_input', () => {
    const swimBase = { id: 's1', workout_id: 'w1', ord: 1, reps: 4, distance_m: 100, updated_at: ISO };
    expect(swimSetSchema.safeParse({ ...swimBase, reps: 0 }).success).toBe(false);
    expect(swimSetSchema.safeParse({ ...swimBase, distance_m: 0 }).success).toBe(false);
    expect(swimSetSchema.safeParse({ ...swimBase, ord: -1 }).success).toBe(false);
    expect(swimSetSchema.safeParse({ ...swimBase, notes: 'x'.repeat(1001) }).success).toBe(false);
    expect(swimSetSchema.safeParse(swimBase).success).toBe(true);

    const gymBase = { id: 'g1', workout_id: 'w1', ord: 1, exercise_id: 'ex1', updated_at: ISO };
    expect(gymSetSchema.safeParse({ ...gymBase, reps: 0 }).success).toBe(false);
    expect(gymSetSchema.safeParse({ ...gymBase, weight_kg: -5 }).success).toBe(false);
    expect(gymSetSchema.safeParse({ ...gymBase, rir: 11 }).success).toBe(false);
    expect(gymSetSchema.safeParse({ ...gymBase, rpe: 11 }).success).toBe(false);
    expect(gymSetSchema.safeParse({ ...gymBase, reps: 10, weight_kg: 60, rir: 2, rpe: 8 }).success).toBe(true);
    for (const ok of [1, 3600])
      expect(gymSetSchema.parse({ ...gymBase, block: 'cardio', duration_s: ok }).duration_s).toBe(ok);
    for (const bad of [0, 3601, 1.5])
      expect(gymSetSchema.safeParse({ ...gymBase, duration_s: bad }).success).toBe(false);
    expect(gymSetSchema.safeParse({ ...gymBase, block: 'otro' }).success).toBe(false);

    const mealBase = { id: 'm1', eaten_at: ISO, slot: 'comida', input_mode: 'text', updated_at: ISO };
    expect(mealSchema.safeParse({ ...mealBase, raw_input: 'a'.repeat(4001) }).success).toBe(false);
    expect(mealSchema.safeParse({ ...mealBase, raw_input: '2 huevos con tortilla' }).success).toBe(true);
  });
});
