import { describe, it, expect } from 'vitest';
import { addDays } from '../../src/shared/dates';
import {
  LAMBDA_ACUTE,
  LAMBDA_CHRONIC,
  SHOULDER_LOAD_HIGH_THRESHOLD,
  computeEwmaAcwr,
  computeMonotonyStrain,
  computeShoulderSubLoad,
  ewmaValue,
  resolveSessionLoad,
  trimpLoadEquivalent,
  zoneTrimp,
  type DailyLoadInput,
} from '../../src/shared/load';

const D = '2026-12-14';

describe('constantes y ewmaValue', () => {
  it('usa λ_acute = 2/8 y λ_chronic = 2/29', () => {
    expect(LAMBDA_ACUTE).toBeCloseTo(2 / 8, 10);
    expect(LAMBDA_CHRONIC).toBeCloseTo(2 / 29, 10);
  });

  it('ewmaValue con carga constante devuelve el valor exacto sin sesgo inicial', () => {
    expect(ewmaValue(Array(21).fill(100), LAMBDA_CHRONIC)).toBeCloseTo(100, 6);
    expect(ewmaValue(Array(7).fill(150), LAMBDA_ACUTE)).toBeCloseTo(150, 6);
    expect(ewmaValue([], LAMBDA_ACUTE)).toBe(0);
  });

  it('ewmaValue agudo reacciona más rápido que el crónico ante un pico reciente', () => {
    const loads = [...Array(21).fill(100), ...Array(7).fill(300)];
    const acute = ewmaValue(loads, LAMBDA_ACUTE);
    const chronic = ewmaValue(loads, LAMBDA_CHRONIC);
    expect(acute).toBeGreaterThan(chronic);
    expect(acute).toBeGreaterThan(250);
  });
});

describe('computeEwmaAcwr desacoplado', () => {
  it('devuelve acwr null si hay menos de 14 días de historial o crónica baja', () => {
    const short: DailyLoadInput[] = [
      { local_date: addDays(D, -1), load_srpe: 300 },
      { local_date: addDays(D, -5), load_srpe: 300 },
    ];
    expect(computeEwmaAcwr(short, D).acwr).toBeNull();

    const lowChronic: DailyLoadInput[] = [
      { local_date: addDays(D, -20), load_srpe: 50 },
      { local_date: addDays(D, -1), load_srpe: 50 },
    ];
    expect(computeEwmaAcwr(lowChronic, D).acwr).toBeNull();
  });

  it('entrenamiento estable da ACWR = 1.0 en carga diaria constante y dentro de zona óptima en días alternos', () => {
    const daily: DailyLoadInput[] = Array.from({ length: 28 }, (_, i) => ({
      local_date: addDays(D, -(i + 1)),
      load_srpe: 200,
    }));
    expect(computeEwmaAcwr(daily, D).acwr).toBe(1);

    const alternating: DailyLoadInput[] = [];
    for (let i = -28; i <= -1; i++) {
      if (Math.abs(i) % 2 === 1) {
        alternating.push({ local_date: addDays(D, i), load_srpe: 250 });
      }
    }
    const res = computeEwmaAcwr(alternating, D);
    expect(res.acwr).not.toBeNull();
    expect(res.acwr!).toBeGreaterThanOrEqual(0.8);
    expect(res.acwr!).toBeLessThanOrEqual(1.3);
  });

  it('desacoplamiento: un pico en los últimos 7 días no infla la carga crónica', () => {
    const baseline: DailyLoadInput[] = [];
    for (let i = -28; i <= -8; i += 2) {
      baseline.push({ local_date: addDays(D, i), load_srpe: 200 });
    }
    const normalWeek = [
      ...baseline,
      { local_date: addDays(D, -6), load_srpe: 200 },
      { local_date: addDays(D, -4), load_srpe: 200 },
      { local_date: addDays(D, -2), load_srpe: 200 },
    ];
    const spikeWeek = [
      ...baseline,
      { local_date: addDays(D, -6), load_srpe: 500 },
      { local_date: addDays(D, -4), load_srpe: 500 },
      { local_date: addDays(D, -2), load_srpe: 500 },
      { local_date: addDays(D, -1), load_srpe: 500 },
    ];
    const rNormal = computeEwmaAcwr(normalWeek, D);
    const rSpike = computeEwmaAcwr(spikeWeek, D);

    expect(rSpike.chronic).toBe(rNormal.chronic);
    expect(rSpike.acute).toBeGreaterThan(rNormal.acute * 2);
    expect(rSpike.acwr!).toBeGreaterThan(2.0);
  });
});

describe('zoneTrimp y resolveSessionLoad', () => {
  it('calcula TRIMP de Edwards desde arreglo o JSON y escala a equivalente sRPE', () => {
    // 10*1 + 20*2 + 15*3 + 5*4 + 0*5 = 10 + 40 + 45 + 20 = 115
    expect(zoneTrimp([10, 20, 15, 5, 0])).toBe(115);
    expect(zoneTrimp(JSON.stringify([10, 20, 15, 5, 0]))).toBe(115);
    expect(trimpLoadEquivalent([10, 20, 15, 5, 0])).toBe(230);
  });

  it('devuelve null con zonas inválidas, negativas o vacías', () => {
    expect(zoneTrimp(null)).toBeNull();
    expect(zoneTrimp('invalido')).toBeNull();
    expect(zoneTrimp([0, 0, 0, 0, 0])).toBeNull();
    expect(zoneTrimp([10, -2, 5, 0, 0])).toBeNull();
    expect(zoneTrimp([10, 20, 30])).toBeNull();
  });

  it('resolveSessionLoad prefiere TRIMP por zonas cuando existe y cae a sRPE si no', () => {
    expect(
      resolveSessionLoad({ local_date: D, duration_min: 50, rpe: 6, load_srpe: 300, hr_zones: [10, 20, 15, 5, 0] }),
    ).toBe(230);
    expect(
      resolveSessionLoad({ local_date: D, duration_min: 50, rpe: 6, load_srpe: 300, hr_zones: null }),
    ).toBe(300);
    expect(
      resolveSessionLoad({ local_date: D, duration_min: 40, rpe: 5 }),
    ).toBe(200);
  });
});

describe('computeMonotonyStrain (Foster)', () => {
  it('calcula mean_7d / sd_7d y strain = load_7d * monotony', () => {
    const varied = computeMonotonyStrain([400, 0, 300, 0, 450, 150, 0]);
    expect(varied.load_7d).toBe(1300);
    expect(varied.monotony).toBeLessThan(1.3);
    expect(varied.strain).toBe(Math.round(1300 * varied.monotony));

    const uniform = computeMonotonyStrain([300, 300, 300, 300, 300, 300, 300]);
    expect(uniform.load_7d).toBe(2100);
    expect(uniform.sd_7d).toBe(0);
    expect(uniform.monotony).toBe(10);
    expect(uniform.strain).toBe(21000);
  });

  it('devuelve ceros sin carga y funciona con entradas de entreno', () => {
    expect(computeMonotonyStrain([0, 0, 0, 0, 0, 0, 0])).toEqual({
      load_7d: 0, mean_7d: 0, sd_7d: 0, monotony: 0, strain: 0,
    });
    const rows: DailyLoadInput[] = Array.from({ length: 7 }, (_, i) => ({
      local_date: addDays(D, -(i + 1)),
      load_srpe: i % 2 === 0 ? 320 : 280,
    }));
    const res = computeMonotonyStrain(rows, D);
    expect(res.load_7d).toBe(4 * 320 + 3 * 280);
    expect(res.monotony).toBeGreaterThan(10);
  });
});

describe('computeShoulderSubLoad', () => {
  it('pondera estilos, paletas y series de empuje/tracción de tren superior en 7 días', () => {
    const res = computeShoulderSubLoad({
      date: D,
      swims: [
        { local_date: addDays(D, -1), distance_m: 1000, stroke: 'crol', equipment: ['paletas'] }, // 1000 * 1.0 * 1.35 = 1350 -> 13.5 u
        { local_date: addDays(D, -2), distance_m: 500, stroke: 'mariposa' }, // 500 * 1.6 = 800 -> 8 u
        { local_date: addDays(D, -3), distance_m: 1000, stroke: 'patada' }, // 1000 * 0.1 = 100 -> 1 u
        { local_date: addDays(D, -9), distance_m: 4000, stroke: 'mariposa' }, // fuera de ventana 7d
      ],
      gymSets: [
        { local_date: addDays(D, -2), sets: 4, muscle_groups: ['pecho', 'hombro'], rir: 2 }, // 4 * 1.5 = 6 u
        { local_date: addDays(D, -3), sets: 4, muscle_groups: ['espalda'], rir: 1 }, // 4 * 1.0 * 1.15 = 4.6 u
        { local_date: addDays(D, -3), sets: 4, muscle_groups: ['pierna'], rir: 1 }, // ignorado
      ],
    });
    expect(res.swim_weighted_m).toBe(2250);
    expect(res.swim_units).toBe(22.5);
    expect(res.gym_upper_sets).toBe(8);
    expect(res.gym_units).toBe(10.6);
    expect(res.total).toBe(33.1);
    expect(res.high).toBe(false);
  });

  it('marca high=true al superar el umbral de sub-carga de hombro', () => {
    const heavy = computeShoulderSubLoad({
      date: D,
      swims: [
        { local_date: addDays(D, -1), distance_m: 2500, stroke: 'crol', equipment: '["paletas"]' },
        { local_date: addDays(D, -3), distance_m: 2500, stroke: 'crol' },
        { local_date: addDays(D, -5), distance_m: 1500, stroke: 'mariposa' },
      ],
      gymSets: [
        { local_date: addDays(D, -2), sets: 12, muscle_groups: ['hombro'] },
      ],
    });
    expect(heavy.total).toBeGreaterThanOrEqual(SHOULDER_LOAD_HIGH_THRESHOLD);
    expect(heavy.high).toBe(true);
  });
});
