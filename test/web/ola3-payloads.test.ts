import { describe, it, expect } from 'vitest';
import { ENTITY_SCHEMAS } from '../../src/shared/entities';

const updated_at = '2026-12-13T12:00:00.000Z';
const id = '01JZZZZZZZZZZZZZZZZZZZZZZZ';
const workout = {
  id,
  local_date: '2026-12-13',
  started_at: null,
  stroke: null,
  duration_min: 30,
  distance_m: null,
  rpe: null,
  source: 'manual',
};
const ok = (entity: keyof typeof ENTITY_SCHEMAS, data: object) =>
  ENTITY_SCHEMAS[entity].safeParse({ ...data, updated_at }).error?.issues ?? [];

/** Un payload que el servidor rechaza se pierde sin avisar: se comprueban contra sus esquemas. */
describe('payloads nuevos de la Ola 3', () => {
  it.each(['natacion', 'fuerza', 'caminata', 'carrera', 'bici', 'otro'])('dictado: entreno %s', (activity) => {
    const kind = activity === 'natacion' ? 'swim' : activity === 'fuerza' ? 'gym' : 'other';
    expect(ok('workout', { ...workout, kind, activity })).toEqual([]);
  });
  it('dictado: dolor en un día sin check-in', () => {
    expect(
      ok('wellness', {
        id: '2026-12-13',
        source: 'manual',
        deleted_at: null,
        local_date: '2026-12-13',
        pain_regions: '[{"region":"hombro_der","level":3}]',
      }),
    ).toEqual([]);
  });
  it('modo piscina: entreno y serie', () => {
    expect(
      ok('workout', {
        ...workout,
        kind: 'swim',
        activity: 'natacion',
        stroke: 'libre',
        moving_min: null,
        avg_hr: null,
        swolf: null,
        kcal_device: null,
        notes: null,
      }),
    ).toEqual([]);
    expect(
      ok('swim_set', {
        id,
        workout_id: id,
        ord: 1,
        block: 'principal',
        reps: 4,
        distance_m: 100,
        stroke: 'patada',
        rest_s: null,
        send_off_s: 120,
        equipment: '["paletas"]',
      }),
    ).toEqual([]);
  });
  it('combo', () => {
    expect(ok('recipe', { id, name: 'Desayuno', yield_g: 250, is_combo: 1 })).toEqual([]);
  });
});
