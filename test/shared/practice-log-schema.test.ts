import { describe, it, expect } from 'vitest';
import { practiceLogSchema } from '../../src/shared/entities';
import { INTENSE_IDS } from '../../src/shared/breath/intense';
import { PATTERN_IDS } from '../../src/shared/breath/patterns';
import { serializePhases } from '../../src/shared/breath/phases';

const ISO = '2026-12-19T12:00:00.000Z';
const base = {
  id: 'p1',
  local_date: '2026-12-19',
  kind: 'respiracion',
  pattern: 'caja',
  minutes: 3,
  logged_at: ISO,
  updated_at: ISO,
};
const parse = (extra: Record<string, unknown> = {}) => practiceLogSchema.safeParse({ ...base, ...extra });

describe('practiceLogSchema v2', () => {
  it('acepta filas viejas sin campos nuevos', () => {
    expect(parse().success).toBe(true);
    expect(parse({ pattern: '478' }).success).toBe(true);
    expect(parse({ pattern: 'suave' }).success).toBe(true);
  });

  it('acepta todos los ids del catálogo y rechaza desconocidos', () => {
    for (const p of PATTERN_IDS) expect(parse({ pattern: p }).success, p).toBe(true);
    expect(parse({ pattern: 'owl' }).success).toBe(false);
  });

  it('acepta las prácticas intensas, que no son ritmos del catálogo', () => {
    expect(INTENSE_IDS).toEqual(['rondas', 'apnea', 'kapalabhati', 'conectada']);
    for (const p of INTENSE_IDS) {
      expect(parse({ pattern: p }).success, p).toBe(true);
      expect(PATTERN_IDS as readonly string[]).not.toContain(p);
    }
  });

  it('acepta una sesión completa con los campos nuevos', () => {
    const r = parse({
      pattern: 'suspiro',
      duration_sec: 180,
      cycles: 20,
      rate_guided: 6.7,
      mood_before: 4,
      mood_after: 2,
      trigger_context: 'sos',
    });
    expect(r.success).toBe(true);
  });

  it('los campos nuevos aceptan null (clientes viejos mandan null)', () => {
    const r = parse({
      duration_sec: null,
      cycles: null,
      rate_guided: null,
      mood_before: null,
      mood_after: null,
      trigger_context: null,
      custom_phases: null,
    });
    expect(r.success).toBe(true);
  });

  it('acota duración, ciclos, ritmo y ánimo', () => {
    expect(parse({ duration_sec: 0 }).success).toBe(false);
    expect(parse({ duration_sec: 3601 }).success).toBe(false);
    expect(parse({ duration_sec: 1.5 }).success).toBe(false);
    expect(parse({ cycles: -1 }).success).toBe(false);
    expect(parse({ cycles: 1001 }).success).toBe(false);
    expect(parse({ rate_guided: 0 }).success).toBe(false);
    expect(parse({ rate_guided: 31 }).success).toBe(false);
    expect(parse({ mood_before: 0 }).success).toBe(false);
    expect(parse({ mood_after: 6 }).success).toBe(false);
    expect(parse({ mood_after: 2.5 }).success).toBe(false);
  });

  it('trigger_context solo admite los orígenes conocidos', () => {
    for (const t of ['manual', 'post_workout', 'sleep', 'sos', 'night'])
      expect(parse({ trigger_context: t }).success, t).toBe(true);
    expect(parse({ trigger_context: 'otro' }).success).toBe(false);
  });

  it('custom_phases: acepta fases seguras y rechaza fuera de cota o mal formadas', () => {
    const good = serializePhases([
      { type: 'inhale', ms: 4000 },
      { type: 'exhale', ms: 6000 },
    ]);
    expect(parse({ pattern: 'libre', custom_phases: good }).success).toBe(true);
    expect(parse({ pattern: 'libre', custom_phases: 'no json' }).success).toBe(false);
    expect(parse({ pattern: 'libre', custom_phases: '[]' }).success).toBe(false);
    // 2-0-1: ciclo de 3 s, hiperventilación
    expect(
      parse({
        pattern: 'libre',
        custom_phases: serializePhases([
          { type: 'inhale', ms: 2000 },
          { type: 'exhale', ms: 1000 },
        ]),
      }).success,
    ).toBe(false);
    // fase de 60 s
    expect(
      parse({
        pattern: 'libre',
        custom_phases: JSON.stringify([
          { type: 'inhale', ms: 60000 },
          { type: 'exhale', ms: 6000 },
        ]),
      }).success,
    ).toBe(false);
    expect(parse({ pattern: 'libre', custom_phases: 'x'.repeat(501) }).success).toBe(false);
  });

  it('conserva kind existente y no admite pausa todavía', () => {
    expect(parse({ kind: 'descanso' }).success).toBe(true);
    expect(parse({ kind: 'pausa' }).success).toBe(false);
  });
});
