import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { acceptanceNote, loadSuggestionFeedback, rpeAdjustment, rpeBias } from '../../src/worker/suggestions/feedback';

beforeEach(resetDb);

const pairs = (diffs: number[]) =>
  diffs.map((d, i) => ({ local_date: `2026-12-${String(10 - i).padStart(2, '0')}`, target_rpe: 6, rpe: 6 + d }));

it('rpeBias exige 6 sesiones y usa solo las más recientes', () => {
  expect(rpeBias(pairs([2, 2, 2, 2, 2]))).toBeNull();
  expect(rpeBias(pairs([1, 1, 2, 1, 2, 1]))).toEqual({ bias: 1.3, samples: 6 });
  // La 7.ª (más vieja) no cuenta.
  expect(rpeBias(pairs([0, 0, 0, 0, 0, 0, 5]))).toEqual({ bias: 0, samples: 6 });
});

it('ajuste acotado: más duro baja 1 RPE y 10% volumen; más fácil solo deja nota', () => {
  expect(rpeAdjustment({ bias: 1.5, samples: 6 })).toMatchObject({ rpeDelta: -1, volumeFactor: 0.9 });
  expect(rpeAdjustment({ bias: 4, samples: 6 }).rpeDelta).toBe(-1); // nunca más de 1
  const easy = rpeAdjustment({ bias: -1.2, samples: 6 });
  expect(easy).toMatchObject({ rpeDelta: 0, volumeFactor: 1 });
  expect(easy.note).toMatch(/más fáciles/);
  expect(rpeAdjustment({ bias: 0.5, samples: 6 })).toEqual({ rpeDelta: 0, volumeFactor: 1, note: null });
  expect(rpeAdjustment(null).note).toBeNull();
});

it('acceptanceNote solo con ≥6 decisiones y tasa baja; nunca excluye', () => {
  const rows = (kind: string, yes: number, no: number) => [
    ...Array(yes).fill({ kind, accepted: 1 }),
    ...Array(no).fill({ kind, accepted: 0 }),
  ];
  expect(acceptanceNote(rows('swim', 0, 5))).toBeNull();
  expect(acceptanceNote(rows('swim', 1, 6))).toMatch(/natación/);
  expect(acceptanceNote(rows('sport', 1, 6))).toContain('sugerencias de deporte:');
  expect(acceptanceNote(rows('gym', 4, 3))).toBeNull();
});

it('loadSuggestionFeedback empareja la última sugerencia del día con el entreno del mismo tipo', async () => {
  await env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-01-01T00:00:00Z')").run();
  const sug = (id: string, d: string, kind: string, target: number, created: string, accepted: number | null = null) =>
    env.DB.prepare(
      "INSERT INTO suggestions (id,user_id,for_date,kind,input,output,accepted,created_at) VALUES (?,'u1',?,'suggest_workout','{}',?,?,?)",
    ).bind(id, d, JSON.stringify({ workout: { kind, target_rpe: target } }), accepted, created);
  const wo = (id: string, d: string, kind: string, rpe: number) =>
    env.DB.prepare(
      "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,rpe,source,updated_at) VALUES (?,'u1',?,?,45,?,'manual','2026-12-01T00:00:00Z')",
    ).bind(id, d, kind, rpe);
  await env.DB.batch([
    sug('s1', '2026-12-05', 'swim', 5, '2026-12-05T06:00:00Z'),
    sug('s1b', '2026-12-05', 'swim', 6, '2026-12-05T07:00:00Z', 1), // la más reciente del día manda
    wo('w1', '2026-12-05', 'swim', 8),
    sug('s2', '2026-12-06', 'gym', 6, '2026-12-06T07:00:00Z', 0),
    wo('w2', '2026-12-06', 'swim', 7), // tipo distinto: no empareja
    sug('s3', '2026-12-14', 'swim', 6, '2026-12-14T07:00:00Z'), // hoy: fuera de rango
  ]);
  const f = await loadSuggestionFeedback(env.DB, 'u1', '2026-12-14');
  expect(f.pairs).toEqual([{ local_date: '2026-12-05', target_rpe: 6, rpe: 8 }]);
  expect(f.decisions.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
    { kind: 'gym', accepted: 0 },
    { kind: 'swim', accepted: 1 },
  ]);
});
