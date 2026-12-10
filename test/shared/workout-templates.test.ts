import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import {
  GYM_TEMPLATES,
  SWIM_TEMPLATES,
  buildDeterministicSuggestion,
  filterGymTemplates,
  scaleSwimTemplate,
  validateSuggestedWorkout,
  type CatalogExercise,
} from '../../src/shared/workout-templates';

function parseSeedCatalog(): CatalogExercise[] {
  const sql4 = readFileSync('migrations/0004_seed_exercises.sql', 'utf8');
  const sql6 = readFileSync('migrations/0006_exercise_images.sql', 'utf8');
  const map = new Map<string, CatalogExercise>();

  for (const m of sql4.matchAll(/INSERT INTO exercises \(id, owner_user_id, name, muscle_groups\) VALUES \('([^']+)', NULL, '([^']+)', '([^']+)'\);/g)) {
    map.set(m[1], {
      id: m[1],
      name: m[2].replace(/''/g, "'"),
      muscle_groups: JSON.parse(m[3]),
      place: null,
      images: [],
    });
  }

  for (const m of sql6.matchAll(/UPDATE exercises SET place = '([^']+)' WHERE id IN \(([^)]+)\);/g)) {
    const place = m[1];
    for (const idMatch of m[2].matchAll(/'([^']+)'/g)) {
      const ex = map.get(idMatch[1]);
      if (ex) ex.place = place;
    }
  }
  for (const m of sql6.matchAll(/UPDATE exercises SET place = '([^']+)' WHERE id = '([^']+)';/g)) {
    const ex = map.get(m[2]);
    if (ex) ex.place = m[1];
  }
  for (const m of sql6.matchAll(/UPDATE exercises SET name = '((?:[^']|'')*)', place = '([^']+)', images = '([^']+)', source_ref = '[^']+' WHERE id = '([^']+)';/g)) {
    const ex = map.get(m[4]);
    if (ex) {
      ex.name = m[1].replace(/''/g, "'");
      ex.place = m[2];
      ex.images = JSON.parse(m[3]);
    }
  }
  for (const m of sql6.matchAll(/INSERT INTO exercises \(id, owner_user_id, name, muscle_groups, place, images, source_ref\) VALUES \('([^']+)', NULL, '((?:[^']|'')*)', '([^']+)', '([^']+)', '([^']+)', '[^']+'\);/g)) {
    map.set(m[1], {
      id: m[1],
      name: m[2].replace(/''/g, "'"),
      muscle_groups: JSON.parse(m[3]),
      place: m[4],
      images: JSON.parse(m[5]),
    });
  }

  return [...map.values()];
}

const CATALOG = parseSeedCatalog();

it('todos los exercise_id en GYM_TEMPLATES existen en el catálogo seed real', () => {
  const ids = new Set(CATALOG.map((e) => e.id));
  const missing: string[] = [];
  for (const tpl of GYM_TEMPLATES) {
    for (const slot of tpl.slots) {
      for (const cid of slot.candidates) {
        if (!ids.has(cid)) missing.push(`${tpl.id}:${cid}`);
      }
    }
  }
  expect(missing).toEqual([]);
});

it('todas las plantillas de natación escalan a múltiplos exactos en alberca de 25 m y 50 m', () => {
  const { constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: { sleep_h: 8 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  for (const pool of [25, 50]) {
    for (const tpl of SWIM_TEMPLATES) {
      const scaled = scaleSwimTemplate(tpl, {
        poolLengthM: pool,
        durationMin: 45,
        constraints,
        medianSwimM: null,
      });
      expect(scaled.swim_blocks!.length).toBeGreaterThan(0);
      for (const b of scaled.swim_blocks!) {
        expect(b.distance_m % pool).toBe(0);
        expect(b.reps).toBeGreaterThanOrEqual(1);
      }
    }
  }
});

it('resuelve rutinas válidas para cada lugar (casa, ligas, mancuernas, kettlebell, pelota, gimnasio)', () => {
  const { readiness, constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: { sleep_h: 8 },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  for (const place of ['cualquiera', 'casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'gimnasio'] as const) {
    const opts = filterGymTemplates(constraints, { mode: 'gym', duration_min: 45, place }, CATALOG);
    expect(opts.length).toBeGreaterThan(0);
    const w = buildDeterministicSuggestion({
      date: '2026-12-10',
      readiness,
      constraints,
      prefs: { mode: 'gym', duration_min: 45, place },
      poolLengthM: 25,
      catalog: CATALOG,
    });
    expect(w.kind).toBe('gym');
    expect(w.gym_exercises!.length).toBeGreaterThanOrEqual(3);
  }
});

it('validateSuggestedWorkout rechaza violaciones a las restricciones duras', () => {
  const { constraints } = deriveReadinessAndConstraints({
    date: '2026-12-10',
    wellness: {
      sleep_h: 5.5,
      pain_regions: JSON.stringify([{ region: 'hombro_der', level: 5 }]),
    },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });

  const badPaddles = validateSuggestedWorkout(
    {
      kind: 'swim',
      template_id: 'swim_aer_02',
      title: 'Fondo',
      focus: 'aerobico',
      estimated_duration_min: 40,
      target_rpe: 4,
      total_distance_m: 1000,
      rationale_es: 'test',
      swim_blocks: [
        { block: 'principal', reps: 5, distance_m: 200, stroke: 'crol', rest_s: 20, send_off_s: null, equipment: ['paletas'] },
      ],
    },
    { poolLengthM: 25, constraints, allowedExerciseIds: new Set(), maxSwimVolumeM: 2000 },
  );
  expect(badPaddles).toEqual({ ok: false, reason: 'viola_sin_paletas' });

  const badPool = validateSuggestedWorkout(
    {
      kind: 'swim',
      template_id: 'swim_rec_01',
      title: 'Test',
      focus: 'recuperacion',
      estimated_duration_min: 30,
      target_rpe: 3,
      total_distance_m: 200,
      rationale_es: 'test',
      swim_blocks: [
        { block: 'principal', reps: 8, distance_m: 25, stroke: 'crol', rest_s: 15, send_off_s: null, equipment: [] },
      ],
    },
    { poolLengthM: 50, constraints, allowedExerciseIds: new Set(), maxSwimVolumeM: 2000 },
  );
  expect(badPool).toEqual({ ok: false, reason: 'distancia_no_multiplo_alberca' });

  const badRpe = validateSuggestedWorkout(
    {
      kind: 'gym',
      template_id: 'gym_hombro_core',
      title: 'Test',
      focus: 'preventivo',
      estimated_duration_min: 30,
      target_rpe: 7,
      rationale_es: 'test',
      gym_exercises: [
        { exercise_id: 'ex_plancha', name: 'Plancha', images: [], sets: 3, reps: 30, rir: 3, rest_s: 45 },
      ],
    },
    { poolLengthM: 25, constraints, allowedExerciseIds: new Set(['ex_plancha']), maxSwimVolumeM: 0 },
  );
  expect(badRpe).toEqual({ ok: false, reason: 'rpe_excede_limite' });
});
