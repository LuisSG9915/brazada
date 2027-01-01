import { describe, it, expect } from 'vitest';
import { weekReview, weekPushBody } from '../../src/shared/weekly-review';
import { addDays } from '../../src/shared/dates';
import type { Progress, ProgressDay } from '../../src/shared/progress';

const END = '2026-12-13';
const mk = (f: (i: number, date: string) => Partial<ProgressDay>): ProgressDay[] =>
  Array.from({ length: 28 }, (_, i) => {
    const date = addDays(END, i - 27);
    return { date, kcal: 0, protein_g: 0, meals: 0, workouts: 0, ...f(i, date) };
  });
const prog = (days: ProgressDay[], over: Partial<Progress> = {}): Progress => ({
  end: END,
  days,
  targets: { kcal: 2000, protein_g: 140 },
  weights: [],
  totals: { logged_days: 20, workouts: 5, swim_m: 0 },
  ...over,
});
/** Últimos 7 días: i >= 21. */
const last = (i: number) => i >= 21;

it('promedia solo los días con registro y cuenta proteína lograda (≥90 % de la meta)', () => {
  const r = weekReview(
    prog(mk((i) => (last(i) && i < 26 ? { meals: 3, kcal: 1900 + (i - 21) * 50, protein_g: i < 24 ? 140 : 100 } : {}))),
  );
  expect(r.loggedDays).toBe(5);
  expect(r.avgKcal).toBe(2000);
  expect(r.proteinDaysHit).toBe(3);
  expect(r.avgProtein).toBeCloseTo(124, 0);
  expect(r.start).toBe('2026-12-07');
  expect(r.highlights).toContain('Registraste comida 5 de 7 días');
  expect(r.highlights).toContain('Llegaste al 90 % o más de tu proteína 3 días');
});

it('semana vacía: sin promedios, y lo dice', () => {
  const r = weekReview(prog(mk(() => ({}))));
  expect(r).toMatchObject({ loggedDays: 0, avgKcal: null, avgProtein: null, proteinDaysHit: null, workouts: 0 });
  expect(r.empty).toBe(true);
});

describe('sin comidas', () => {
  const FOOD = /comida|registra|proteína|calor|kcal|cena/i;
  const texts = (r: ReturnType<typeof weekReview>) => [...r.highlights, r.tip, r.next_week_action].join(' ');
  const trained = prog(mk((i) => (i === 22 || i === 24 ? { workouts: 1 } : {})));

  it('con entrenos habla de ellos', () => {
    const r = weekReview(trained, { avg_sleep_h: 7 });
    expect(r.highlights).toEqual(['2 entrenos en 2 días']);
    expect(r.tip).toBe('Mantuviste tu entreno. Repite el ritmo la próxima semana.');
    expect(r.next_week_action).toBe('Repite tus días de entreno de esta semana.');
    expect(texts(r)).not.toMatch(FOOD);
    expect(r.empty).toBe(false);
  });

  it('con solo sueño invita a entrenar, sin reclamar nada', () => {
    const r = weekReview(prog(mk(() => ({}))), { avg_sleep_h: 7 });
    expect(r.highlights).toEqual([]);
    expect(r.tip).toMatch(/Agenda un entreno corto/);
    expect(r.next_week_action).toMatch(/2 sesiones cortas de 25 minutos/);
    expect(texts(r)).not.toMatch(FOOD);
    expect(r.empty).toBe(false);
  });

  it('si durmió poco, la acción es dormir', () => {
    const r = weekReview(trained, { avg_sleep_h: 6 });
    expect(r.next_week_action).toMatch(/Acuéstate 30 minutos antes/);
    expect(texts(r)).not.toMatch(FOOD);
  });

  it('el aviso empieza por los entrenos', () => {
    expect(weekPushBody(weekReview(trained, { swim_m: 1500 }))).toBe('2 entrenos · 1500 m. Toca para ver tu revisión.');
  });
});

it('cuenta entrenos y días con entreno; compara con la semana anterior', () => {
  const r = weekReview(
    prog(
      mk((i) => {
        if (i >= 21) return { meals: 1, workouts: i % 2 ? 2 : 0 };
        if (i >= 14) return { meals: 1, workouts: 1 };
        return {};
      }),
    ),
  );
  expect(r.workouts).toBe(8);
  expect(r.workoutDays).toBe(4);
  expect(r.prev).toEqual({ loggedDays: 7, workouts: 7 });
  expect(r.highlights).toContain('8 entrenos en 4 días');
});

it('peso: diferencia contra el último registro anterior a la semana; sin pesaje esta semana, null', () => {
  const days = mk((i) => (last(i) ? { meals: 1 } : {}));
  expect(
    weekReview(
      prog(days, {
        weights: [
          { date: '2026-12-01', kg: 80 },
          { date: '2026-12-12', kg: 79.3 },
        ],
      }),
    ).weightDeltaKg,
  ).toBe(-0.7);
  expect(
    weekReview(
      prog(days, {
        weights: [
          { date: '2026-12-01', kg: 80 },
          { date: '2026-12-05', kg: 79 },
        ],
      }),
    ).weightDeltaKg,
  ).toBeNull();
  expect(weekReview(prog(days, { weights: [{ date: '2026-12-12', kg: 79 }] })).weightDeltaKg).toBeNull();
  expect(
    weekReview(
      prog(days, {
        weights: [
          { date: '2026-12-01', kg: 80 },
          { date: '2026-12-12', kg: 80.4 },
        ],
      }),
    ).highlights.join(),
  ).not.toMatch(/peso/);
});

it('consejo según el punto más débil', () => {
  const full = (over: Partial<ProgressDay>) =>
    weekReview(prog(mk((i) => (last(i) ? { meals: 3, kcal: 2000, protein_g: 140, workouts: 1, ...over } : {}))));
  expect(full({}).tip).toMatch(/Vas muy bien/);
  expect(full({ protein_g: 60 }).tip).toMatch(/proteína/);
  expect(full({ workouts: 0 }).tip).toMatch(/entreno/);
  expect(weekReview(prog(mk((i) => (i >= 24 ? { meals: 1 } : {})))).tip).toMatch(/una comida al día/);
});

it('sin meta de proteína no inventa días logrados', () => {
  expect(
    weekReview(
      prog(
        mk((i) => (last(i) ? { meals: 1, protein_g: 100 } : {})),
        { targets: null },
      ),
    ).proteinDaysHit,
  ).toBeNull();
});

it('cuerpo del push', () => {
  const r = weekReview(
    prog(
      mk((i) => (last(i) ? { meals: 1, workouts: 1 } : {})),
      {
        weights: [
          { date: '2026-12-01', kg: 80 },
          { date: '2026-12-12', kg: 79.5 },
        ],
      },
    ),
  );
  expect(weekPushBody(r)).toBe('7/7 días registrados · 7 entrenos. Toca para ver tu revisión.');
});

describe('consejo y promedios honestos', () => {
  /** Seis días completos y el de hoy apenas empezado. */
  const week = (kcal: number) =>
    prog(
      mk((i) => {
        if (i < 21) return {};
        const today = i === 27;
        return {
          meals: today ? 1 : 3,
          kcal: today ? 300 : kcal,
          protein_g: today ? 20 : 140,
          workouts: i === 23 ? 1 : 0,
        };
      }),
    );

  it('el día en curso no baja el promedio', () => {
    const r = weekReview(week(1900), { today: END });
    expect(r.loggedDays).toBe(7);
    expect(r.avgKcal).toBe(1900);
    expect(r.avgProtein).toBe(140);
  });

  it('si hoy es el único día con registro, se promedia', () => {
    const r = weekReview(prog(mk((i) => (i === 27 ? { meals: 1, kcal: 300, protein_g: 20 } : {}))), { today: END });
    expect(r.avgKcal).toBe(300);
  });

  it('no felicita con las calorías lejos de la meta, por debajo o por encima', () => {
    for (const kcal of [1200, 2700]) {
      expect(weekReview(week(kcal), { today: END }).tip).toBe(
        'Tus calorías promedio quedaron lejos de tu meta. Revisa si faltó apuntar algo.',
      );
    }
  });

  it('cerca de la meta sí felicita', () => {
    expect(weekReview(week(1900), { today: END }).tip).toMatch(/Vas muy bien/);
  });

  it('en modo suave no habla de calorías', () => {
    expect(weekReview(week(1200), { gentle: true, today: END }).tip).not.toMatch(/calor/i);
  });

  it('la frase de proteína dice desde cuánto cuenta', () => {
    expect(weekReview(week(1900)).highlights).toContain('Llegaste al 90 % o más de tu proteína 6 días');
  });

  it('con el periodo ya terminado, su último día también cuenta', () => {
    const r = weekReview(week(1900), { today: addDays(END, 1) });
    expect(r.avgKcal).toBe(1671);
  });

  it('lejos de la meta, la acción no pide repetir las comidas', () => {
    for (const kcal of [1200, 2700]) {
      expect(weekReview(week(kcal), { today: END, swim_m: 1500 }).next_week_action).toBe(
        'Registra todo lo que comes y marca cada día como completo.',
      );
    }
  });

  it('en modo suave y lejos de la meta, ni elogia ni pide repetir', () => {
    const r = weekReview(week(1200), { gentle: true, today: END });
    expect(r.tip).toBe('Gracias por cuidarte esta semana.');
    expect(r.next_week_action).toBe('Haz espacio para algo que te haga bien esta semana.');
  });
});
