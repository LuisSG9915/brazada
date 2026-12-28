import { it, expect, describe } from 'vitest';
import {
  CYCLE_MAX_DAYS,
  CYCLE_MIN_DAYS,
  cyclePhase,
  cycleSummary,
  periodStarts,
  type CycleLogRow,
} from '../../src/shared/cycle';
import { addDays } from '../../src/shared/dates';

const log = (local_date: string, flow: number | null, extra: Partial<CycleLogRow> = {}): CycleLogRow => ({
  local_date,
  flow,
  ...extra,
});

it('el rango válido de ciclos es de 21 a 45 días', () => {
  expect(CYCLE_MIN_DAYS).toBe(21);
  expect(CYCLE_MAX_DAYS).toBe(45);
});

it('periodStarts agrupa días consecutivos con flujo y abre tanda tras un hueco', () => {
  const logs = [
    log('2026-11-02', 3),
    log('2026-11-01', 2),
    log('2026-11-03', 1), // mismo periodo, desordenado
    log('2026-11-05', 0), // sin sangrado: no cuenta
    log('2026-11-29', 2),
    log('2026-11-30', 1),
    log('2026-12-01', 0, { deleted_at: '2026-12-02T00:00:00Z' }), // borrado: no cuenta
  ];
  expect(periodStarts(logs)).toEqual(['2026-11-01', '2026-11-29']);
});

it('cycleSummary: promedio, min/max, próximo periodo y día del ciclo', () => {
  const starts = ['2026-10-01', '2026-10-28', '2026-11-26', '2026-12-27']; // 27, 29 y 31 días
  const logs = starts.flatMap((s) => [log(s, 2), log(addDays(s, 1), 1)]);
  const s = cycleSummary(logs, '2026-12-29');
  expect(s.starts).toEqual(starts);
  expect(s.avgLength).toBe(29);
  expect(s.min).toBe(27);
  expect(s.max).toBe(31);
  expect(s.nextPeriod).toBe('2027-01-25');
  expect(s.dayOfCycle).toBe(3);
  expect(s.phase).toBe('menstruacion');
});

it('ciclos fuera de 21–45 días no cuentan para el promedio', () => {
  const logs = [
    log('2026-10-01', 2),
    log('2026-10-05', 2), // 4 días: inválido
    log('2026-11-01', 2),
    log('2026-11-29', 2),
    log('2026-12-27', 2), // 27, 28 y 29
  ];
  const s = cycleSummary(logs, '2026-12-27');
  expect(s.avgLength).toBe(28); // (27+28+28)/3 ≈ 27.7
  expect(s.min).toBe(27);
  expect(s.max).toBe(28);
});

it('cyclePhase reparte menstruación, folicular, ovulación y lutea', () => {
  // Promedio 28: ovulación alrededor del día 15; ventana ancha, del día 9 al 17.
  expect(cyclePhase('2026-12-01', '2026-12-01', 28)).toBe('menstruacion'); // día 1
  expect(cyclePhase('2026-12-05', '2026-12-01', 28)).toBe('menstruacion'); // día 5
  expect(cyclePhase('2026-12-08', '2026-12-01', 28)).toBe('folicular');
  expect(cyclePhase('2026-12-13', '2026-12-01', 28)).toBe('ovulacion');
  expect(cyclePhase('2026-12-17', '2026-12-01', 28)).toBe('ovulacion');
  expect(cyclePhase('2026-12-20', '2026-12-01', 28)).toBe('lutea');
  expect(cyclePhase('2026-11-30', '2026-12-01', 28)).toBeNull(); // antes del inicio
  expect(cyclePhase('2026-12-13', null, null)).toBeNull();
  expect(cyclePhase('2026-12-13', '2026-12-01', null)).toBeNull(); // sin promedio no estima fase
});

it('la ovulación se cuenta hacia atrás desde el próximo periodo y no se estima con ciclos irregulares', () => {
  // Ciclo de 40 días: ovulación hacia el día 27, no a la mitad (día 20).
  expect(cyclePhase('2026-12-18', '2026-12-01', 40)).toBe('folicular');
  expect(cyclePhase('2026-12-27', '2026-12-01', 40)).toBe('ovulacion');
  const s = cycleSummary([log('2026-09-01', 2), log('2026-09-23', 2), log('2026-11-02', 2)], '2026-11-15'); // 22 y 40
  expect(s.irregular).toBe(true);
  expect(s.phase).toBeNull();
});

it('sin registros: resumen vacío', () => {
  expect(cycleSummary([], '2026-12-27')).toEqual({
    starts: [],
    avgLength: null,
    min: null,
    max: null,
    irregular: false,
    nextPeriod: null,
    daysLate: null,
    dayOfCycle: null,
    phase: null,
  });
});

it('un solo inicio: día del ciclo sí, promedio, próximo periodo y fase no', () => {
  const s = cycleSummary([log('2026-12-20', 2)], '2026-12-22');
  expect(s.dayOfCycle).toBe(3);
  expect(s.avgLength).toBeNull();
  expect(s.nextPeriod).toBeNull();
  expect(s.phase).toBeNull();
});

it('días solo con síntomas (flujo null) no cuentan como periodo', () => {
  const s = cycleSummary([log('2026-12-20', null, { symptoms: '["colicos"]' }), log('2026-12-21', null)], '2026-12-22');
  expect(s.starts).toEqual([]);
  expect(s.dayOfCycle).toBeNull();
});

it('un día sin registrar a mitad del periodo no abre otro; dos días sí', () => {
  expect(periodStarts([log('2026-11-29', 2), log('2026-11-30', 2), log('2026-12-02', 1)])).toEqual(['2026-11-29']);
  expect(periodStarts([log('2026-11-29', 2), log('2026-11-30', 0), log('2026-12-01', 1)])).toEqual(['2026-11-29']);
  expect(periodStarts([log('2026-11-29', 2), log('2026-12-02', 2)])).toEqual(['2026-11-29', '2026-12-02']);
  // Manchado leve a mitad del ciclo: no es otro periodo.
  expect(periodStarts([log('2026-11-01', 2), log('2026-11-14', 1), log('2026-11-29', 2)])).toEqual([
    '2026-11-01',
    '2026-11-29',
  ]);
});

it('con retraso: cuenta los días y deja de estimar fase', () => {
  const logs = [log('2026-11-01', 2), log('2026-11-29', 2)]; // promedio 28, se espera el 27 de diciembre
  expect(cycleSummary(logs, '2026-12-26')).toMatchObject({ daysLate: 0, phase: 'lutea' });
  expect(cycleSummary(logs, '2026-12-27')).toMatchObject({ daysLate: 0, phase: null });
  expect(cycleSummary(logs, '2026-12-30')).toMatchObject({ nextPeriod: '2026-12-27', daysLate: 3, phase: null });
});

it('cycleSummary ignora registros posteriores a la fecha', () => {
  const s = cycleSummary([log('2026-12-01', 2), log('2026-12-28', 2)], '2026-12-10');
  expect(s.starts).toEqual(['2026-12-01']);
  expect(s.dayOfCycle).toBe(10);
});

import { amenorrheaDays } from '../../src/shared/cycle';

describe('amenorrea', () => {
  const log = (d: string) => ({ local_date: d, flow: 2 });
  it('más de 90 días sin periodo con al menos 2 registrados avisa', () => {
    expect(amenorrheaDays([log('2026-06-01'), log('2026-06-29')], '2026-12-18')).toBeGreaterThan(90);
  });
  it('periodo reciente no avisa', () => {
    expect(amenorrheaDays([log('2026-11-01'), log('2026-11-29')], '2026-12-18')).toBeNull();
  });
  it('un solo periodo registrado (uso reciente) no avisa', () => {
    expect(amenorrheaDays([log('2026-01-01')], '2026-12-18')).toBeNull();
  });
});
