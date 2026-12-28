import { it, expect } from 'vitest';
import { findPatterns, MIN_GROUP, type FindingDay } from '../../src/shared/findings';
import { addDays } from '../../src/shared/dates';

const START = '2026-09-14'; // lunes
const build = (n: number, f: (i: number, date: string) => Partial<FindingDay>): FindingDay[] =>
  Array.from({ length: n }, (_, i) => {
    const date = addDays(START, i);
    return { date, kcal: 2000, protein_g: 120, meals: 3, workouts: 0, sleep_h: null, ...f(i, date) };
  });
const ids = (d: FindingDay[]) => findPatterns(d).map((f) => f.id);

it('sin datos o sin diferencias no inventa nada', () => {
  expect(findPatterns([])).toEqual([]);
  expect(ids(build(60, () => ({})))).toEqual([]);
});

it('días de entreno vs. sin entreno: exige muestra y diferencia real', () => {
  const days = build(40, (i) => (i % 2 ? { workouts: 1, kcal: 2400 } : {}));
  const f = findPatterns(days).find((x) => x.id === 'entreno_calorias')!;
  expect(f.title).toBe('Comes más los días que entrenas');
  expect(f.detail).toContain('2400 kcal');
  expect(f.detail).toContain('2000 kcal');
  expect(f.detail).toContain('400 kcal de diferencia');
  expect(ids(build(40, (i) => (i % 2 ? { workouts: 1, kcal: 2100 } : {})))).not.toContain('entreno_calorias'); // 100 kcal: ruido
  const few = build(40, (i) => (i < MIN_GROUP - 1 ? { workouts: 1, kcal: 3000 } : {}));
  expect(ids(few)).not.toContain('entreno_calorias');
});

it('entrenar y comer menos se redacta al revés', () => {
  expect(
    findPatterns(build(40, (i) => (i % 2 ? { workouts: 1, kcal: 1600 } : {}))).find((x) => x.id === 'entreno_calorias')!
      .title,
  ).toBe('Comes menos los días que entrenas');
});

it('días sin registro no cuentan como 0 kcal', () => {
  const days = build(40, (i) => (i % 2 ? { workouts: 1, kcal: 2000 } : i % 5 === 0 ? { meals: 0, kcal: 0 } : {}));
  expect(ids(days)).not.toContain('entreno_calorias');
});

it('fin de semana vs. entre semana', () => {
  const days = build(42, (i) => (i % 7 >= 5 ? { kcal: 2600 } : {}));
  const f = findPatterns(days).find((x) => x.id === 'fin_de_semana')!;
  expect(f.title).toBe('Los fines de semana comes más');
  expect(f.detail).toContain('600 kcal de diferencia');
});

it('sueño: compara las calorías del mismo día cuya noche termina en date (dormir poco vs. dormir bien)', () => {
  const days = build(40, (i) => {
    const short = i % 2 === 1;
    // La noche registrada en `date` es la que termina esa mañana; comparamos contra las comidas de ese mismo `date`.
    return { sleep_h: short ? 5.5 : 8, kcal: short ? 2450 : 2000 };
  });
  const f = findPatterns(days).find((x) => x.id === 'sueno_calorias')!;
  expect(f.title).toBe('Comes más cuando duermes poco');
  expect(f.detail).toMatch(/menos de 6.5 h comes en promedio 2450 kcal/);
  expect(f.detail).toMatch(/7.5 h o más, 2000 kcal/);
  // Si el pico de calorías ocurre en el día siguiente (cuando durmió bien), no se atribuye a dormir poco.
  const shifted = build(40, (i) => ({
    sleep_h: i % 2 === 1 ? 5.5 : 8,
    kcal: i % 2 === 0 && i > 0 ? 2450 : 2000,
  }));
  expect(findPatterns(shifted).find((x) => x.id === 'sueno_calorias')!.title).toBe('Comes menos cuando duermes poco');
  expect(ids(build(40, () => ({ sleep_h: 5 })))).not.toContain('sueno_calorias'); // un solo grupo
  expect(ids(build(40, () => ({ sleep_h: null })))).not.toContain('sueno_calorias');
});

it('día de la semana en que más se olvida registrar: pide 4 semanas y diferencia clara', () => {
  const miercoles = (i: number) => i % 7 === 2;
  const days = build(56, (i) => (miercoles(i) && i % 14 !== 2 ? { meals: 0, kcal: 0 } : {}));
  const f = findPatterns(days).find((x) => x.id === 'dia_olvidado')!;
  expect(f.title).toBe('Los miércoles registras menos');
  expect(f.detail).toContain('50 %');
  expect(f.detail).toContain('100 %');
  expect(ids(build(21, (i) => (i % 7 === 2 ? { meals: 0, kcal: 0 } : {})))).not.toContain('dia_olvidado'); // menos de 4 semanas
  expect(ids(build(56, (i) => (i === 2 || i === 16 ? { meals: 0, kcal: 0 } : {})))).not.toContain('dia_olvidado'); // 75 %: no es tan bajo
});

it('cena tardía (>= 21:30) vs. temprana (< 20:30) detecta efecto en sleep_score, sleep_h o resting_hr', () => {
  // La cena del día i-1 afecta la noche que termina en el día i
  const byScore = build(30, (i) => {
    const prevWasLate = i > 0 && (i - 1) % 2 === 0;
    return {
      last_meal_hour: i % 2 === 0 ? 22.0 : 19.5,
      sleep_score: prevWasLate ? 64 : 84,
    };
  });
  const fScore = findPatterns(byScore).find((x) => x.id === 'cena_tardia_sueno')!;
  expect(fScore).toBeDefined();
  expect(fScore.category).toBe('sueno');
  expect(fScore.title).toMatch(/peor calidad de sueño/);
  expect(fScore.detail).toContain('64/100');
  expect(fScore.detail).toContain('84/100');

  const byRhr = build(30, (i) => {
    const prevWasLate = i > 0 && (i - 1) % 2 === 0;
    return {
      last_meal_hour: i % 2 === 0 ? 21.75 : 20.0,
      resting_hr: prevWasLate ? 62 : 55,
    };
  });
  const fRhr = findPatterns(byRhr).find((x) => x.id === 'cena_tardia_sueno')!;
  expect(fRhr).toBeDefined();
  expect(fRhr.title).toMatch(/pulso en reposo/);

  // Sin diferencia real no dispara
  const flat = build(30, (i) => ({ last_meal_hour: i % 2 === 0 ? 22.0 : 19.5, sleep_score: 78 }));
  expect(ids(flat)).not.toContain('cena_tardia_sueno');
});

it('sueño corto o VFC baja vs. esfuerzo en alberca (SWOLF / RPE)', () => {
  const bySwolf = build(30, (i) => {
    const isSwim = i % 2 === 0;
    const short = i % 4 === 0;
    return isSwim ? { workouts: 1, has_swim: true, sleep_h: short ? 5.8 : 7.8, swim_swolf: short ? 45 : 40 } : {};
  });
  const fSwolf = findPatterns(bySwolf).find((x) => x.id === 'sueno_vfc_alberca')!;
  expect(fSwolf).toBeDefined();
  expect(fSwolf.category).toBe('entreno');
  expect(fSwolf.detail).toContain('SWOLF');
  expect(fSwolf.detail).toContain('45');
  expect(fSwolf.detail).toContain('40');

  const byHrvRpe = build(30, (i) => {
    const isLow = i < 6;
    return {
      workouts: 1,
      has_swim: true,
      hrv_ms: isLow ? 38 : 65,
      workout_rpe: isLow ? 8 : 5.5,
    };
  });
  const fHrv = findPatterns(byHrvRpe).find((x) => x.id === 'sueno_vfc_alberca')!;
  expect(fHrv).toBeDefined();
  expect(fHrv.detail).toMatch(/VFC/);
  expect(fHrv.detail).toMatch(/RPE/);
});

it('carbohidratos altos vs. bajos en días de entreno y rendimiento percibido', () => {
  const days = build(24, (i) => {
    const highCarbs = i % 2 === 0;
    return {
      workouts: 1,
      carbs_g: highCarbs ? 280 : 130,
      workout_rpe: highCarbs ? 5.2 : 7.4,
    };
  });
  const f = findPatterns(days).find((x) => x.id === 'carbs_rendimiento')!;
  expect(f).toBeDefined();
  expect(f.category).toBe('entreno');
  expect(f.title).toMatch(/más ligero/);
  expect(f.detail).toContain('280 g');
  expect(f.detail).toContain('130 g');

  // Si los carbohidratos son casi iguales, no dispara
  const flatCarbs = build(24, (i) => ({ workouts: 1, carbs_g: 200 + (i % 2) * 10, workout_rpe: i % 2 ? 5 : 8 }));
  expect(ids(flatCarbs)).not.toContain('carbs_rendimiento');
});

it('alerta suave de micronutrientes en los últimos 7 días registrados (fibra, hierro, potasio/magnesio con natación)', () => {
  const lowFiberAndK = build(10, (i) => ({
    fiber_g: 12,
    iron_mg: 10,
    potassium_mg: 1600,
    magnesium_mg: 180,
    has_swim: i === 8,
    workouts: i === 8 ? 1 : 0,
  }));
  const f = findPatterns(lowFiberAndK).find((x) => x.id === 'micronutrientes_bajos')!;
  expect(f).toBeDefined();
  expect(f.category).toBe('micronutrientes');
  expect(f.detail).toContain('fibra');
  expect(f.detail).toContain('potasio');
  expect(f.detail).toContain('magnesio');
  expect(f.detail).not.toContain('hierro');

  // Sin natación esa semana, potasio/magnesio bajos solos no disparan
  const noSwimLowK = build(10, () => ({
    fiber_g: 26,
    iron_mg: 12,
    potassium_mg: 1500,
    magnesium_mg: 170,
  }));
  expect(ids(noSwimLowK)).not.toContain('micronutrientes_bajos');

  // Sin datos de micronutrientes (null), no dispara falsos positivos
  expect(ids(build(10, () => ({})))).not.toContain('micronutrientes_bajos');
});

it('los días a medio registrar no cuentan para comparar calorías ni para nutrientes bajos', () => {
  const half = build(40, (i) => (i % 2 ? { workouts: 1, kcal: 2400, complete: false } : {}));
  expect(ids(half)).not.toContain('entreno_calorias');
  expect(ids(build(10, () => ({ fiber_g: 5, complete: false })))).not.toContain('micronutrientes_bajos');
});

it('los días antes del primer registro no son olvidos, y el día va en plural', () => {
  // Empieza a usar la app en la semana 5; antes no hay nada.
  const nuevo = build(56, (i) => (i < 30 ? { meals: 0, kcal: 0 } : {}));
  expect(ids(nuevo)).not.toContain('dia_olvidado');
  const domingos = build(56, (i) => (i % 7 === 6 ? { meals: 0, kcal: 0 } : {}));
  const f = findPatterns(domingos).find((x) => x.id === 'dia_olvidado')!;
  expect(f.title).toBe('Los domingos registras menos');
});
