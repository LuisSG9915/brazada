import { describe, expect, it } from 'vitest';
import {
  computeMuscleSnapshot,
  heatLevelFor,
  normalizeMuscleGroups,
  periodWindow,
} from '../../src/shared/muscle-volume';

describe('muscle-volume', () => {
  it('calcula ventanas de día, semana y mes (actual y anterior)', () => {
    const today = '2026-12-26'; // sábado
    expect(periodWindow(today, 'day', 0)).toMatchObject({ from: '2026-12-26', to: '2026-12-26' });
    expect(periodWindow(today, 'day', 1)).toMatchObject({ from: '2026-12-25', to: '2026-12-25' });
    expect(periodWindow(today, 'week', 0)).toMatchObject({ from: '2026-12-21', to: '2026-12-27' });
    expect(periodWindow(today, 'week', 1)).toMatchObject({ from: '2026-12-14', to: '2026-12-20' });
    expect(periodWindow(today, 'month', 0)).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodWindow(today, 'month', 1)).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('normaliza muscle_groups desde arreglo o JSON string sin duplicados', () => {
    expect(normalizeMuscleGroups(['Espalda', 'Dorsales', 'Bíceps'])).toEqual(['espalda', 'brazo']);
    expect(normalizeMuscleGroups('["Cuádriceps","Glúteo"]')).toEqual(['pierna', 'gluteo']);
    expect(normalizeMuscleGroups(null)).toEqual([]);
  });

  it('asigna niveles botánicos 0..3 según periodo', () => {
    expect([0, 1, 3, 6].map((n) => heatLevelFor(n, 'day'))).toEqual([0, 1, 2, 3]);
    expect([0, 2, 7, 12].map((n) => heatLevelFor(n, 'week'))).toEqual([0, 1, 2, 3]);
    expect([0, 5, 20, 30].map((n) => heatLevelFor(n, 'month'))).toEqual([0, 1, 2, 3]);
  });

  it('las series son solo de pesas y en el músculo principal; el resto colorea el mapa', () => {
    const snap = computeMuscleSnapshot({
      today: '2026-12-26',
      period: 'week',
      offset: 0,
      workouts: [
        { id: 'w1', local_date: '2026-12-24', kind: 'gym', duration_min: 40, title: 'Fuerza' },
        { id: 'w2', local_date: '2026-12-26', kind: 'swim', duration_min: 35, distance_m: 1200, stroke: 'crol' },
        { id: 'w3', local_date: '2026-12-25', kind: 'other', activity: 'carrera', duration_min: 24 },
        { id: 'w_old', local_date: '2026-12-10', kind: 'gym', duration_min: 45 },
      ],
      gymSets: [
        { workout_id: 'w1', exercise_id: 'ex_remo', reps: 10 },
        { workout_id: 'w1', exercise_id: 'ex_remo', reps: 10 },
        { workout_id: 'w1', exercise_id: 'ex_remo', reps: 10 },
        { workout_id: 'w1', exercise_id: 'ex_remo', reps: 10 },
        { workout_id: 'w1', exercise_id: 'ex_press', reps: 8 },
        { workout_id: 'w_old', exercise_id: 'ex_press', reps: 8 },
      ],
      swimSets: [
        { workout_id: 'w2', reps: 4, distance_m: 100, stroke: 'patada' },
        { workout_id: 'w2', reps: 8, distance_m: 100, stroke: 'pull' },
      ],
      exercises: [
        { id: 'ex_remo', name: 'Remo con mancuerna', muscle_groups: ['Espalda', 'Bíceps'] },
        { id: 'ex_press', name: 'Press de pecho', muscle_groups: ['Pecho', 'Hombro'] },
      ],
    });

    expect(snap.muscles.espalda.series).toBe(4);
    expect(snap.muscles.brazo.series).toBe(0);
    expect(snap.muscles.brazo.level).toBeGreaterThan(0);
    expect(snap.muscles.pierna.series).toBe(0);
    expect(snap.muscles.gluteo.series).toBe(0);
    expect(snap.muscles.gluteo.level).toBeGreaterThan(0);
    expect(snap.totalSeries).toBe(5);
    expect(snap.muscles.espalda.sessions).toBe(2);
    expect(snap.muscles.espalda.exercises.some((c) => c.includes('Remo con mancuerna'))).toBe(true);
    expect(snap.muscles.pecho.series).toBe(1);
    expect(snap.touchedGroups).toBe(7);
    expect(snap.pace).toBe('Equilibrado');
  });

  it('devuelve estado vacío sereno y sin culpa cuando no hay entrenos', () => {
    const snap = computeMuscleSnapshot({
      today: '2026-12-26',
      period: 'day',
      offset: 0,
      workouts: [],
      gymSets: [],
      swimSets: [],
      exercises: [],
    });
    expect(snap.totalSeries).toBe(0);
    expect(snap.touchedGroups).toBe(0);
    expect(snap.pace).toBe('En pausa');
    expect(snap.taliBubble).toMatch(/Descansar también es parte del ritmo/);
    expect(snap.taliBubble).not.toMatch(/XP|medalla|insignia|racha|fallaste/i);
  });

  it('el cardio de máquina cuenta sobre todo en piernas y dice que es cardio', () => {
    const snap = computeMuscleSnapshot({
      today: '2026-12-26',
      period: 'day',
      offset: 0,
      gymSets: [],
      swimSets: [],
      exercises: [],
      workouts: [{ id: 'e', local_date: '2026-12-26', kind: 'other', activity: 'cardio', duration_min: 36 }],
    });
    expect(snap.muscles.pierna.series).toBe(0);
    expect(snap.muscles.pierna.level).toBe(2);
    expect(snap.totalSeries).toBe(0);
    expect(snap.touchedGroups).toBe(3);
    expect(snap.pace).toBe('En ritmo');
    expect(snap.taliBubble).not.toMatch(/Sin sesiones/);
    expect(snap.muscles.pierna.exercises).toEqual(['Cardio · 36 min']);
  });
});
