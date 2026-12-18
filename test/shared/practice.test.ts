import { it, expect } from 'vitest';
import {
  PATTERNS, PRACTICE_DURATIONS, PRACTICE_PATTERNS, PHASE_LABEL, patternCycleSeconds, phaseAt,
} from '../../src/shared/practice';

it('patrones propios con sus fases y duraciones sugeridas', () => {
  expect(PRACTICE_PATTERNS).toEqual(['caja', '478', 'suave']);
  expect(patternCycleSeconds('caja')).toBe(16);
  expect(patternCycleSeconds('478')).toBe(19);
  expect(patternCycleSeconds('suave')).toBe(10);
  expect(PATTERNS.caja.phases.map((p) => p.seconds)).toEqual([4, 4, 4, 4]);
  expect(PATTERNS['478'].phases.map((p) => p.kind)).toEqual(['inhala', 'sostiene', 'exhala']);
  expect(PATTERNS.suave.phases.map((p) => p.kind)).toEqual(['inhala', 'exhala']);
  expect(PRACTICE_DURATIONS).toEqual([1, 3, 5]);
  expect(PHASE_LABEL).toMatchObject({ inhala: 'Inhala', sostiene: 'Sostén', exhala: 'Exhala' });
});

it('phaseAt recorre el ciclo fase por fase y reinicia al completo', () => {
  expect(phaseAt('caja', 0)).toMatchObject({ index: 0, remaining: 4 });
  expect(phaseAt('caja', 0).phase.kind).toBe('inhala');
  expect(phaseAt('caja', 3)).toMatchObject({ index: 0, remaining: 1 });
  expect(phaseAt('caja', 4)).toMatchObject({ index: 1, remaining: 4 });
  expect(phaseAt('caja', 8).phase.kind).toBe('exhala');
  expect(phaseAt('caja', 12).phase.kind).toBe('sostiene');
  expect(phaseAt('caja', 15)).toMatchObject({ index: 3, remaining: 1 });
  expect(phaseAt('caja', 16).index).toBe(0); // ciclo completo, vuelve a empezar
  expect(phaseAt('caja', 17).index).toBe(0);
  expect(phaseAt('suave', 9)).toMatchObject({ index: 1, remaining: 1 });
});
