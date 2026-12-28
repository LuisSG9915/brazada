import { expect, it } from 'vitest';
import { breathCareFrom, CARE_UNREADABLE } from '../../src/shared/breath/care';
import { LEARN_DAYS, withLearning } from '../../src/shared/breath/learning';
import { recommend, SOS, type RecommenderInput } from '../../src/shared/breath/recommender';

type Row = Parameters<typeof withLearning>[1][number];
const HOY = '2026-12-28';
const DIA = 15;
const NOCHE = 22;
let n = 0;
/** `veces` sesiones con ese cambio de ánimo; la hora va directa en `logged_at` porque `hourOf` lee UTC. */
const filas = (pattern: string, hour: number, pares: [number, number][], extra: Partial<Row> = {}): Row[] =>
  pares.map(([mood_before, mood_after]) => ({
    id: `r${n++}`,
    kind: 'respiracion',
    pattern: pattern as Row['pattern'],
    local_date: '2026-12-20',
    minutes: 3,
    logged_at: `2026-12-20T${String(hour).padStart(2, '0')}:00:00.000Z`,
    mood_before,
    mood_after,
    trigger_context: 'manual',
    ...extra,
  }));
const mas = (cambio: number, veces = 3): [number, number][] => Array(veces).fill([2, 2 + cambio]);

const entrada: RecommenderInput = {
  hour: DIA,
  minutesSinceWorkout: null,
  sleepH: 7.5,
  mood: 4,
  stress: 3,
  energyLevel: 'normal',
};
const sugiere = (rows: Row[], over: Partial<RecommenderInput> = {}, care = breathCareFrom(null)) => {
  const input = { ...entrada, ...over };
  return withLearning(recommend(input), rows, {
    today: HOY,
    hour: input.hour,
    care,
    hourOf: (iso) => new Date(iso).getUTCHours(),
  });
};
const regla = (over: Partial<RecommenderInput> = {}) => recommend({ ...entrada, ...over });

it('de día propone el ritmo con el que se termina mejor, con su motivo', () => {
  const s = sugiere([...filas('coherente', DIA, mas(0)), ...filas('suave', DIA, mas(1, 4))]);
  expect(s).toEqual({
    patternId: 'suave',
    minutes: 5,
    trigger: 'manual',
    showSupport: false,
    reason: 'De día sueles terminar mejor con Suave 4-6 (4 sesiones).',
  });
});

it('de noche compara solo sesiones de noche y conserva el origen', () => {
  const rows = [...filas('478', NOCHE, mas(0)), ...filas('suave', 2, mas(1)), ...filas('coherente', DIA, mas(3, 9))];
  expect(sugiere(rows, { hour: NOCHE })).toMatchObject({
    patternId: 'suave',
    minutes: 3,
    trigger: 'night',
    reason: 'Por la noche sueles terminar mejor con Suave 4-6 (3 sesiones).',
  });
});

it('Suspiro siempre dura 90 s', () => {
  const rows = [...filas('coherente', DIA, mas(0)), ...filas('suspiro', DIA, mas(2))];
  expect(sugiere(rows)).toMatchObject({ patternId: 'suspiro', minutes: 1.5, trigger: 'manual' });
});

it('sin datos suficientes no cambia nada', () => {
  const casos: Row[][] = [
    [],
    filas('suave', DIA, mas(2, 9)), // un solo ritmo
    [...filas('coherente', DIA, mas(0)), ...filas('suave', DIA, mas(2, 2))], // dos sesiones no bastan
    [...filas('coherente', DIA, mas(1)), ...filas('suave', DIA, mas(1))], // iguales
    [...filas('coherente', DIA, mas(-2)), ...filas('suave', DIA, mas(0))], // mejor, pero no sube
    [...filas('coherente', DIA, mas(2)), ...filas('suave', DIA, mas(1))], // ya gana la regla
  ];
  for (const rows of casos) expect(sugiere(rows)).toEqual(regla());
});

it('medio punto exacto basta, aunque los promedios no sean exactos en binario; menos, no', () => {
  // 1/6 frente a 4/6: la diferencia es 0.5.
  const base = filas('coherente', DIA, [...mas(0, 5), ...mas(1, 1)]);
  expect(sugiere([...base, ...filas('suave', DIA, [...mas(0, 2), ...mas(1, 4)])]).patternId).toBe('suave');
  expect(sugiere([...base, ...filas('suave', DIA, [...mas(0, 3), ...mas(1, 3)])])).toEqual(regla());
});

it('si el ritmo de la regla tiene pocas sesiones, se compara con el segundo mejor', () => {
  const pocas = filas('coherente', DIA, mas(3, 2));
  expect(sugiere([...pocas, ...filas('suave', DIA, mas(1)), ...filas('caja', DIA, mas(0))]).patternId).toBe('suave');
  expect(sugiere([...pocas, ...filas('suave', DIA, mas(1)), ...filas('caja', DIA, mas(1))])).toEqual(regla());
});

it('dos mejores empatados: manda la regla', () => {
  const rows = [...filas('coherente', DIA, mas(0)), ...filas('suave', DIA, mas(2)), ...filas('caja', DIA, mas(2))];
  expect(sugiere(rows)).toEqual(regla());
});

it('ignora lo que no cuenta', () => {
  const base = filas('coherente', DIA, mas(0));
  const extras: Partial<Row>[] = [
    { trigger_context: 'sos' },
    { deleted_at: '2026-12-21T00:00:00.000Z' },
    { kind: 'descanso' },
    { local_date: '2026-09-29' }, // hace 90 días: fuera de la ventana de 90 que incluye hoy
    { local_date: '2026-12-29' },
    { mood_after: null },
    { mood_before: null },
    { mood_after: 9 },
    { logged_at: 'ayer' },
    { custom_phases: '[{"type":"inhale","ms":6000},{"type":"exhale","ms":6000}]' }, // otra duración, otro ritmo
  ];
  expect(LEARN_DAYS).toBe(90);
  for (const x of extras)
    expect(sugiere([...base, ...filas('suave', DIA, mas(2), x)]), JSON.stringify(x)).toEqual(regla());
  expect(sugiere([...base, ...filas('suave', DIA, mas(2), { local_date: '2026-09-30' })]).patternId).toBe('suave');
  for (const p of ['libre', 'activacion', 'bajar', '478'])
    expect(sugiere([...base, ...filas(p, DIA, mas(2))])).toEqual(regla());
  // Empezar en 5 no puede subir: no castiga al ritmo.
  expect(sugiere([...base, ...filas('suave', DIA, [...mas(1), [5, 5], [5, 5], [5, 5]])]).reason).toContain(
    '(3 sesiones)',
  );
});

it('SOS y entreno reciente siempre ganan', () => {
  const rows = [...filas('coherente', DIA, mas(0)), ...filas('suave', DIA, mas(3, 9))];
  for (const over of [{ stress: 7 }, { mood: 1 }, { minutesSinceWorkout: 10 }])
    expect(sugiere(rows, over)).toEqual(regla(over));
  expect(sugiere(rows, { mood: 1 })).toMatchObject({ ...SOS, showSupport: true });
});

it('con cuidado no compara ni propone ritmos con retención', () => {
  const conRetencion = [...filas('caja', DIA, mas(3)), ...filas('coherente', DIA, mas(0))];
  for (const care of [breathCareFrom('["hipertension"]'), CARE_UNREADABLE]) {
    expect(sugiere(conRetencion, {}, care)).toEqual(regla());
    // La regla nocturna 4-7-8 llega como Suave: la comparación es contra Suave.
    const noche = [
      ...filas('suave', NOCHE, mas(1)),
      ...filas('coherente', NOCHE, mas(1)),
      ...filas('478', NOCHE, mas(-1)),
    ];
    expect(sugiere(noche, { hour: NOCHE }, care)).toMatchObject({
      patternId: 'suave',
      reason: regla({ hour: NOCHE }).reason,
    });
  }
});

it('el motivo no presume una causa', () => {
  const { reason } = sugiere([...filas('coherente', DIA, mas(0)), ...filas('suave', DIA, mas(1))]);
  expect(reason).not.toMatch(/ayud|funcion|cura|trata|ansiedad/i);
});

it('los ritmos nuevos no entran en la sugerencia, por buenas que sean sus sesiones', () => {
  const rows = ['abdominal', 'labios', 'oceanica'].flatMap((id) => filas(id, DIA, mas(3)));
  expect(sugiere([...rows, ...filas('coherente', DIA, mas(0))])).toEqual(regla());
});
