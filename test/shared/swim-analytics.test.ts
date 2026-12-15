import { describe, it, expect } from 'vitest';
import {
  aerobicSwimEfficiency,
  normalizedSwolfByPace,
  computeSessionEfficiency,
  computeSessionPaceDrift,
  isCssTestStale,
  estimatePassiveCss,
  buildSwimProgressSummary,
  analyzeSwimProgress,
  type SwimAnalyticsSession,
  type SwimAnalyticsSet,
} from '../../src/shared/swim-analytics';
import { calibrateSendOffS, estimateSwimDuration } from '../../src/shared/swim';

describe('eficiencia aeróbica y SWOLF normalizado', () => {
  it('calcula speed_m_per_s / avg_hr y SWOLF normalizado por ritmo', () => {
    // 100 s/100m => 1.0 m/s; con 140 lpm => 1 / 140 = 0.00714
    expect(aerobicSwimEfficiency(100, 140)).toBe(0.00714);
    // Más rápido (95 s/100m) con misma FC => mayor eficiencia aeróbica
    expect(aerobicSwimEfficiency(95, 140)!).toBeGreaterThan(aerobicSwimEfficiency(100, 140)!);
    // Misma velocidad con menor FC => mayor eficiencia aeróbica
    expect(aerobicSwimEfficiency(100, 132)!).toBeGreaterThan(aerobicSwimEfficiency(100, 140)!);

    expect(aerobicSwimEfficiency(null, 140)).toBeNull();
    expect(aerobicSwimEfficiency(100, 0)).toBeNull();

    // SWOLF 48 a 120 s/100m => 48 / 1.2 = 40.0
    expect(normalizedSwolfByPace(48, 120)).toBe(40);
    expect(normalizedSwolfByPace(null, 120)).toBeNull();
  });

  it('deriva eficiencia completa de una sesión usando moving_min o sets', () => {
    const eff = computeSessionEfficiency({
      id: 'w1',
      date: '2026-12-01',
      distance_m: 1500,
      moving_min: 25, // 1500s / 15 = 100 s/100m
      duration_min: 35,
      avg_hr: 140,
      swolf: 42,
    });
    expect(eff).toEqual({
      pace_100_s: 100,
      speed_m_per_s: 1,
      aerobic_efficiency: 0.00714,
      normalized_swolf: 42,
    });
  });
});

describe('deriva intra-sesión de ritmo', () => {
  it('prioriza series principal y detecta deriva positiva, estable y split negativo', () => {
    const sets: SwimAnalyticsSet[] = [
      { ord: 1, block: 'calentamiento', reps: 1, distance_m: 200, avg_pace_100_s: 130 },
      { ord: 2, block: 'principal', reps: 4, distance_m: 100, avg_pace_100_s: 100 },
      { ord: 3, block: 'principal', reps: 4, distance_m: 100, avg_pace_100_s: 106 },
      { ord: 4, block: 'afloje', reps: 1, distance_m: 200, avg_pace_100_s: 135 },
    ];
    const drift = computeSessionPaceDrift(sets)!;
    expect(drift).toMatchObject({
      first_half_pace_100_s: 100,
      second_half_pace_100_s: 106,
      drift_s: 6,
      drift_pct: 6,
      status: 'alto',
      sets_used: 2,
    });

    const neg = computeSessionPaceDrift([
      { ord: 1, block: 'principal', reps: 4, distance_m: 100, avg_pace_100_s: 104 },
      { ord: 2, block: 'principal', reps: 4, distance_m: 100, avg_pace_100_s: 100 },
    ])!;
    expect(neg.drift_s).toBe(-4);
    expect(neg.status).toBe('negativo');

    const stable = computeSessionPaceDrift([
      { ord: 1, block: 'principal', reps: 4, distance_m: 100, avg_pace_100_s: 105 },
      { ord: 2, block: 'principal', reps: 4, distance_m: 100, avg_pace_100_s: 106 },
    ])!;
    expect(stable.status).toBe('estable');

    expect(computeSessionPaceDrift([{ ord: 1, block: 'principal', reps: 4, distance_m: 100, avg_pace_100_s: 105 }])).toBeNull();
  });
});

describe('CSS pasivo cuando la prueba tiene >6 semanas o no existe', () => {
  const recentSessions: SwimAnalyticsSession[] = [
    {
      id: 's1',
      date: '2026-12-01',
      distance_m: 1600,
      moving_min: 30,
      duration_min: 40,
      avg_hr: 145,
      swolf: 44,
      sets: [
        { ord: 1, block: 'calentamiento', reps: 1, distance_m: 300, stroke: 'crol', avg_pace_100_s: 125 },
        { ord: 2, block: 'principal', reps: 6, distance_m: 100, stroke: 'crol', avg_pace_100_s: 103 },
        { ord: 3, block: 'principal', reps: 4, distance_m: 100, stroke: 'pecho', avg_pace_100_s: 135 },
      ],
    },
    {
      id: 's2',
      date: '2026-12-06',
      distance_m: 1800,
      moving_min: 32,
      duration_min: 42,
      avg_hr: 146,
      swolf: 43,
      sets: [
        { ord: 1, block: 'principal', reps: 5, distance_m: 200, stroke: 'crol', avg_pace_100_s: 105 },
      ],
    },
  ];

  it('no activa CSS pasivo si la prueba formal tiene <=42 días', () => {
    expect(isCssTestStale({ local_date: '2026-11-10', css_pace_100_s: 102 }, '2026-12-10')).toBe(false);
    const res = estimatePassiveCss(
      recentSessions,
      { local_date: '2026-11-10', css_pace_100_s: 102 },
      '2026-12-10',
    );
    expect(res).toMatchObject({
      needed: false,
      estimated_css_100_s: null,
      effective_css_100_s: 102,
      source: 'test',
    });
  });

  it('estima CSS pasivo desde bloques principal de crol/libre cuando no hay prueba o tiene >42 días', () => {
    expect(isCssTestStale({ local_date: '2026-10-01', css_pace_100_s: 108 }, '2026-12-10')).toBe(true);
    expect(isCssTestStale(null, '2026-12-10')).toBe(true);

    const res = estimatePassiveCss(
      recentSessions,
      { local_date: '2026-10-01', css_pace_100_s: 108 },
      '2026-12-10',
    );
    // Top 50% de [103, 105] es 103 => 103 / 1.03 = 100.0
    expect(res).toMatchObject({
      needed: true,
      estimated_css_100_s: 100,
      effective_css_100_s: 100,
      source: 'pasivo',
      confidence: 'media',
      sample_sets: 2,
    });
  });
});

describe('resumen humano en español y reporte completo', () => {
  it('genera frase "Nadas 100 m X s más rápido con el mismo esfuerzo"', () => {
    const sessions: SwimAnalyticsSession[] = [
      { id: '1', date: '2026-11-01', distance_m: 1000, moving_min: 19, duration_min: 25, avg_hr: 142, swolf: 46 }, // 114 s/100m
      { id: '2', date: '2026-11-05', distance_m: 1000, moving_min: 19, duration_min: 25, avg_hr: 144, swolf: 46 }, // 114 s/100m
      { id: '3', date: '2026-12-01', distance_m: 1000, moving_min: 18.333, duration_min: 24, avg_hr: 143, swolf: 44 }, // 110 s/100m
      { id: '4', date: '2026-12-05', distance_m: 1000, moving_min: 18.333, duration_min: 24, avg_hr: 143, swolf: 44 }, // 110 s/100m
    ];
    const cmp = buildSwimProgressSummary(sessions);
    expect(cmp.has_comparison).toBe(true);
    expect(cmp.pace_delta_s).toBe(-4);
    expect(cmp.summary_es).toBe('Nadas 100 m 4 s más rápido con el mismo esfuerzo.');
    expect(cmp.efficiency_delta_pct!).toBeGreaterThan(0);
  });

  it('detecta mejora con menor FC manteniendo el ritmo', () => {
    const sessions: SwimAnalyticsSession[] = [
      { id: '1', date: '2026-11-01', distance_m: 1000, moving_min: 18, duration_min: 24, avg_hr: 150, swolf: 45 },
      { id: '2', date: '2026-12-01', distance_m: 1000, moving_min: 18, duration_min: 24, avg_hr: 142, swolf: 44 },
    ];
    const cmp = buildSwimProgressSummary(sessions);
    expect(cmp.summary_es).toBe('Mantienes tu ritmo con 8 lpm menos de esfuerzo.');
  });

  it('arma el reporte completo con zonas porcentuales derivadas del CSS pasivo', () => {
    const sessions: SwimAnalyticsSession[] = [
      {
        id: '1',
        date: '2026-11-15',
        distance_m: 1200,
        moving_min: 22,
        duration_min: 30,
        avg_hr: 145,
        swolf: 45,
        sets: [
          { ord: 1, block: 'principal', reps: 4, distance_m: 100, stroke: 'crol', avg_pace_100_s: 106 },
          { ord: 2, block: 'principal', reps: 4, distance_m: 100, stroke: 'crol', avg_pace_100_s: 108 },
        ],
      },
      {
        id: '2',
        date: '2026-12-05',
        distance_m: 1200,
        moving_min: 21,
        duration_min: 28,
        avg_hr: 145,
        swolf: 43,
        sets: [
          { ord: 1, block: 'principal', reps: 4, distance_m: 100, stroke: 'crol', avg_pace_100_s: 103 },
          { ord: 2, block: 'principal', reps: 4, distance_m: 100, stroke: 'crol', avg_pace_100_s: 104 },
        ],
      },
    ];
    const report = analyzeSwimProgress({ sessions, latestBenchmark: null, today: '2026-12-10' });
    expect(report.sessions_analyzed).toBe(2);
    expect(report.passive_css.source).toBe('pasivo');
    expect(report.passive_css.effective_css_100_s).toBe(100.5);
    expect(report.zones).toEqual({ rapido: 95, umbral: 101, aerobico: 108, tecnica: 112 });
    expect(report.latest_drift?.status).toBe('estable');
    expect(report.summary_es).toMatch(/más rápido con el mismo esfuerzo/);
  });
});

describe('calibración de send_off_s y ritmo con zonas porcentuales de CSS', () => {
  it('calibrateSendOffS usa zonas porcentuales y redondea a múltiplos de 5 s', () => {
    expect(calibrateSendOffS({ distanceM: 100, stroke: 'crol', zone: 'aerobico', restS: 15, cssPace100s: 100 })).toBe(125); // 107 + 15 = 122 -> 125
    expect(calibrateSendOffS({ distanceM: 100, stroke: 'crol', zone: 'umbral', restS: 15, cssPace100s: 100 })).toBe(115); // 100 + 15 = 115
    expect(calibrateSendOffS({ distanceM: 100, stroke: 'crol', zone: 'rapido', restS: 20, cssPace100s: 100 })).toBe(115); // 95 + 20 = 115
    expect(calibrateSendOffS({ distanceM: 100, stroke: 'crol', zone: 'aerobico', restS: 15, cssPace100s: null })).toBeNull();
  });

  it('estimateSwimDuration ajusta el ritmo por RPE usando zonas porcentuales cuando hay CSS', () => {
    const tecnica = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 3, cssPace100s: 100 })!;
    const aerobico = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 5, cssPace100s: 100 })!;
    const umbral = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 8, cssPace100s: 100 })!;
    const rapido = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 9, cssPace100s: 100 })!;
    expect(rapido.movingMin).toBeLessThanOrEqual(umbral.movingMin);
    expect(umbral.movingMin).toBeLessThan(aerobico.movingMin);
    expect(aerobico.movingMin).toBeLessThanOrEqual(tecnica.movingMin);
  });
});
