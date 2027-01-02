import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates';
import { postcards, type PostcardMeal, type PostcardWorkout } from '../../src/shared/postcards';

const meal = (local_date: string, slot = 'desayuno'): PostcardMeal => ({ local_date, slot });
const gym = (id: string, local_date: string, extra: Partial<PostcardWorkout> = {}): PostcardWorkout => ({
  id,
  local_date,
  kind: 'gym',
  duration_min: 55,
  ...extra,
});
const swim = (id: string, local_date: string, distance_m: number) =>
  gym(id, local_date, { kind: 'swim', distance_m, duration_min: 45 });
const run = (from: string, n: number) => Array.from({ length: n }, (_, i) => meal(addDays(from, i)));
const ids = (p: ReturnType<typeof postcards>) => p.map((x) => x.id);

describe('postales', () => {
  it('sin registros no hay ninguna', () => expect(postcards([], [])).toEqual([]));

  it('primera comida y primer entreno, con su fecha y lo de ese día', () => {
    const p = postcards([meal('2026-12-05', 'cena')], [gym('w1', '2026-12-06')]);
    expect(ids(p)).toEqual(['first-workout', 'first-meal']);
    expect(p[0]).toMatchObject({ date: '2026-12-06', title: 'Primer entreno', workoutId: 'w1' });
    expect(p[0]!.message).toBe('Ese día fue fuerza, 55 minutos.');
    expect(p[1]!.message).toBe('Una cena. Con eso empezó tu historial.');
    expect(p[1]!.workoutId).toBeUndefined();
  });

  it('con varias comidas el primer día, cuenta la que se comió antes', () => {
    const p = postcards(
      [
        { ...meal('2026-12-05', 'cena'), eaten_at: '2026-12-06T02:00:00Z' },
        { ...meal('2026-12-05', 'desayuno'), eaten_at: '2026-12-05T14:00:00Z' },
      ],
      [],
    );
    expect(p[0]!.message).toBe('Un desayuno. Con eso empezó tu historial.');
  });

  it('sin actividad conocida dice cuánto entrenaste', () => {
    const p = postcards([], [gym('o', '2026-12-05', { kind: 'other', duration_min: 30 })]);
    expect(p[0]!.message).toBe('Ese día entrenaste 30 minutos.');
  });

  it('un registro antiguo agregado después cambia la fecha', () => {
    const p = postcards([meal('2026-12-05'), meal('2026-11-30')], []);
    expect(p[0]!.date).toBe('2026-11-30');
  });

  it('días seguidos: comida o entreno, sin perdonar huecos, y fecha del primer día que se logra', () => {
    const p = postcards(run('2026-12-01', 2), [gym('w', '2026-12-03')]);
    expect(p.find((x) => x.id === 'streak-3')).toMatchObject({
      date: '2026-12-03',
      message: 'Del 1 al 3 de diciembre anotaste algo cada día.',
    });
    expect(ids(postcards([...run('2026-12-01', 2), meal('2026-12-04')], []))).not.toContain('streak-3');
    const again = postcards([...run('2026-12-30', 7), ...run('2027-01-20', 14)], []);
    expect(again.find((x) => x.id === 'streak-7')!.message).toBe(
      'Del 30 de diciembre al 5 de enero anotaste algo cada día.',
    );
    expect(again.find((x) => x.id === 'streak-14')!.date).toBe('2027-02-02');
    const gentle = postcards(run('2026-12-01', 14), [], { gentle: true });
    expect(ids(gentle)).toEqual(['first-meal']);
  });

  it('distancias: la fecha del entreno que cruza la meta, aunque cruce dos', () => {
    const p = postcards([], [swim('a', '2026-12-01', 600), swim('b', '2026-12-02', 5800)]);
    expect(p.find((x) => x.id === 't:1k')).toMatchObject({ date: '2026-12-02', workoutId: 'b', stamp: '1 km' });
    expect(p.find((x) => x.id === 't:5k')!.message).toBe('Nadaste 5,800 m en 45 minutos y llegaste a 6.4 km en total.');
    expect(ids(p).indexOf('t:5k')).toBeLessThan(ids(p).indexOf('t:1k'));
    expect(ids(p)).not.toContain('t:cozumel');
    // Solo los metros nadados cuentan.
    expect(ids(postcards([], [gym('c', '2026-12-01', { distance_m: 9000 })]))).toEqual(['first-workout']);
  });

  it('diez entrenos: el décimo por fecha y hora; ignora filas sin fecha', () => {
    const ws = Array.from({ length: 10 }, (_, i) => gym(`w${i}`, addDays('2026-12-01', i * 2)));
    const p = postcards([], [...ws, gym('x', '')]);
    expect(p[0]).toMatchObject({ id: 'workouts-10', date: '2026-12-19', workoutId: 'w9', stamp: '10' });
  });
});
