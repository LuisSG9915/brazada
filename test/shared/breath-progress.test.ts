import { expect, it } from 'vitest';
import { shouldOfferFive, withAcceptedMinutes, type ProgressInput } from '../../src/shared/breath/progress';
import { recommend, SOS } from '../../src/shared/breath/recommender';

type Row = ProgressInput['session'];
const HOY = '2026-12-28';
let n = 0;
const fila = (extra: Partial<Row> = {}): Row => ({
  id: `r${n++}`,
  kind: 'respiracion',
  pattern: 'suave',
  local_date: '2026-12-20',
  minutes: 3,
  duration_sec: 182,
  logged_at: '2026-12-20T18:00:00.000Z',
  trigger_context: 'manual',
  ...extra,
});
const ofrece = (over: Partial<ProgressInput> = {}) =>
  shouldOfferFive({
    session: fila({ local_date: HOY }),
    rows: [fila(), fila()],
    hour: 12,
    acceptedMinutes: null,
    askedOn: null,
    ...over,
  });

it('ofrece 5 minutos con tres sesiones de unos 3 minutos en 14 días, contando la actual', () => {
  expect(ofrece()).toBe(true);
  expect(ofrece({ rows: [fila()] })).toBe(false);
  for (const pattern of ['478', 'caja', 'bajar'] as const)
    expect(ofrece({ session: fila({ pattern, local_date: HOY }), rows: [fila({ pattern }), fila({ pattern })] })).toBe(
      true,
    );
});

it('la actual no cuenta dos veces si ya está en el historial', () => {
  const session = fila({ local_date: HOY });
  expect(ofrece({ session, rows: [session, fila()] })).toBe(false);
});

it('cada sesión dura de 160 a 240 s', () => {
  const con = (duration_sec: number | null) => ofrece({ rows: [fila(), fila({ duration_sec })] });
  expect([159, 160, 240, 241, null].map(con)).toEqual([false, true, true, false, false]);
  expect(ofrece({ session: fila({ local_date: HOY, duration_sec: 90 }), rows: [fila(), fila(), fila()] })).toBe(false);
});

it('la ventana es de 14 días con hoy incluido', () => {
  expect(ofrece({ rows: [fila(), fila({ local_date: '2026-12-15' })] })).toBe(true);
  expect(ofrece({ rows: [fila(), fila({ local_date: '2026-12-14' })] })).toBe(false);
  expect(ofrece({ rows: [fila(), fila({ local_date: '2026-12-29' })] })).toBe(false);
});

it('no ofrece si en alguna bajó el ánimo o se termina con ánimo bajo', () => {
  const tres = [fila(), fila(), fila()];
  expect(ofrece({ rows: [...tres, fila({ mood_before: 4, mood_after: 3 })] })).toBe(false);
  expect(ofrece({ rows: [...tres, fila({ mood_before: 3, mood_after: 3 })] })).toBe(true);
  const fin = (mood_after: number, mood_before?: number) =>
    ofrece({ session: fila({ local_date: HOY, mood_before, mood_after }) });
  expect([fin(1), fin(2), fin(3), fin(3, 4)]).toEqual([false, false, true, false]);
});

it('no aparece de noche, tras SOS ni en ritmos fuera de la progresión', () => {
  expect([20, 21, 3, 5].map((hour) => ofrece({ hour }))).toEqual([true, false, false, true]);
  for (const trigger_context of ['sos', 'night'] as const)
    expect(ofrece({ session: fila({ local_date: HOY, trigger_context }) })).toBe(false);
  for (const pattern of ['suspiro', 'activacion', 'libre', 'coherente'] as const)
    expect(ofrece({ session: fila({ pattern, local_date: HOY }), rows: [fila({ pattern }), fila({ pattern })] })).toBe(
      false,
    );
});

it('ignora otros ritmos, otra duración de Caja, descansos y borradas', () => {
  for (const x of [
    { pattern: 'caja' },
    { custom_phases: '[]' },
    { kind: 'descanso' },
    { deleted_at: '2026-12-21T00:00:00.000Z' },
  ] as Partial<Row>[])
    expect(ofrece({ rows: [fila(), fila(x)] }), JSON.stringify(x)).toBe(false);
});

it('no repite: ya aceptada, o preguntada hace menos de 30 días', () => {
  expect(ofrece({ acceptedMinutes: 5 })).toBe(false);
  expect(ofrece({ askedOn: '2026-11-29' })).toBe(false); // hace 29 días
  expect(ofrece({ askedOn: '2026-11-28' })).toBe(true); // hace 30
});

it('la sugerencia usa los 5 minutos aceptados para ese ritmo, menos en SOS y Suspiro', () => {
  const base = { hour: 15, minutesSinceWorkout: null, sleepH: 7, mood: 4, stress: 2, energyLevel: 'baja' as const };
  const suave = recommend(base);
  expect(withAcceptedMinutes(suave, { suave: 5 })).toEqual({ ...suave, minutes: 5 });
  expect(withAcceptedMinutes(suave, { caja: 5 })).toEqual(suave);
  const bajar = recommend({ ...base, minutesSinceWorkout: 5 });
  expect(withAcceptedMinutes(bajar, { bajar: 5 }).minutes).toBe(5);
  const sos = { ...suave, ...SOS };
  expect(withAcceptedMinutes(sos, { suspiro: 5 })).toEqual(sos);
});
