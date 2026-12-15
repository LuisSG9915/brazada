import { describe, it, expect } from 'vitest';
import { computeWeeklyBuffer, FAT_MIN_G_PER_KG } from '../../src/shared/targets';

const baseTarget = { kcal: 2200, protein_g: 144, carbs_g: 250, fat_g: 70 };

describe('computeWeeklyBuffer', () => {
  it('ignora días sin consumo registrado y devuelve meaningful=false sin datos suficientes', () => {
    const empty = computeWeeklyBuffer({
      days: [
        { date: '2026-12-03', consumedKcal: 0, targetKcal: 2200 },
        { date: '2026-12-04', consumedKcal: 0, targetKcal: 2200 },
      ],
      todayTarget: baseTarget,
      weightKg: 80,
    });
    expect(empty.days_counted).toBe(0);
    expect(empty.delta_kcal).toBe(0);
    expect(empty.daily_adjust_kcal).toBe(0);
    expect(empty.adjusted_kcal).toBe(2200);
    expect(empty.meaningful).toBe(false);
    expect(empty.message).toBeNull();

    const oneDay = computeWeeklyBuffer({
      days: [{ date: '2026-12-08', consumedKcal: 2700, targetKcal: 2200 }],
      todayTarget: baseTarget,
      weightKg: 80,
    });
    expect(oneDay.days_counted).toBe(1);
    expect(oneDay.meaningful).toBe(false);
    expect(oneDay.message).toBeNull();
  });

  it('redistribuye suavemente un superávit acumulado y lo topa en ±200 kcal/día por defecto', () => {
    const res = computeWeeklyBuffer({
      days: [
        { date: '2026-12-05', consumedKcal: 2600, targetKcal: 2200 }, // +400
        { date: '2026-12-06', consumedKcal: 2700, targetKcal: 2200 }, // +500
        { date: '2026-12-07', consumedKcal: 2500, targetKcal: 2200 }, // +300
      ],
      todayTarget: baseTarget,
      weightKg: 80,
    });
    // delta = +1200, /3 = -400 -> topado a -200
    expect(res.delta_kcal).toBe(1200);
    expect(res.days_counted).toBe(3);
    expect(res.daily_adjust_kcal).toBe(-200);
    expect(res.adjusted_kcal).toBe(2000);
    expect(res.protein_g).toBe(144);
    expect(res.fat_g).toBeGreaterThanOrEqual(Math.ceil(FAT_MIN_G_PER_KG * 80));
    expect(res.adjusted_carbs_g).toBe(200);
    expect(res.meaningful).toBe(true);
    expect(res.message).toMatch(/-200 kcal/);
    // Cara amable: sin palabras de culpa
    expect(res.message).not.toMatch(/exceso|culpa|pasaste|castigo|deuda/i);
  });

  it('redistribuye suavemente un déficit acumulado sumando carbohidratos y respetando tope configurable 150–250', () => {
    const res = computeWeeklyBuffer({
      days: [
        { date: '2026-12-06', consumedKcal: 1800, targetKcal: 2200 }, // -400
        { date: '2026-12-07', consumedKcal: 1700, targetKcal: 2200 }, // -500
      ],
      todayTarget: baseTarget,
      weightKg: 80,
      remainingDays: 2,
      maxDailyAdjustKcal: 250,
    });
    // delta = -900, /2 = +450 -> topado a +250
    expect(res.delta_kcal).toBe(-900);
    expect(res.daily_adjust_kcal).toBe(250);
    expect(res.adjusted_kcal).toBe(2450);
    expect(res.protein_g).toBe(144);
    expect(res.fat_g).toBe(70);
    expect(res.adjusted_carbs_g).toBe(250 + Math.round(250 / 4));
    expect(res.meaningful).toBe(true);
    expect(res.message).toMatch(/\+250 kcal/);

    // Un tope fuera de rango se acota a [150, 250]
    const lowCap = computeWeeklyBuffer({
      days: [
        { date: '2026-12-06', consumedKcal: 1500, targetKcal: 2200 },
        { date: '2026-12-07', consumedKcal: 1500, targetKcal: 2200 },
      ],
      todayTarget: baseTarget,
      weightKg: 80,
      maxDailyAdjustKcal: 50,
    });
    expect(lowCap.daily_adjust_kcal).toBe(150);

    const highCap = computeWeeklyBuffer({
      days: [
        { date: '2026-12-06', consumedKcal: 1500, targetKcal: 2200 },
        { date: '2026-12-07', consumedKcal: 1500, targetKcal: 2200 },
      ],
      todayTarget: baseTarget,
      weightKg: 80,
      maxDailyAdjustKcal: 500,
    });
    expect(highCap.daily_adjust_kcal).toBe(250);
  });

  it('no muestra mensaje si el ajuste diario es demasiado pequeño (< 40 kcal)', () => {
    const res = computeWeeklyBuffer({
      days: [
        { date: '2026-12-06', consumedKcal: 2250, targetKcal: 2200 },
        { date: '2026-12-07', consumedKcal: 2240, targetKcal: 2200 },
      ],
      todayTarget: baseTarget,
      weightKg: 80,
      remainingDays: 3,
    });
    // delta = +90 -> -30 kcal/día
    expect(res.daily_adjust_kcal).toBe(-30);
    expect(res.meaningful).toBe(false);
    expect(res.message).toBeNull();
  });

  it('protege estrictamente los pisos de proteína y grasa al recortar calorías', () => {
    // 80 kg -> fatFloor = 64g (576 kcal), protein = 160g (640 kcal) => floorKcal = 1216 kcal
    const tightTarget = { kcal: 1260, protein_g: 160, carbs_g: 11, fat_g: 64 };
    const res = computeWeeklyBuffer({
      days: [
        { date: '2026-12-06', consumedKcal: 2000, targetKcal: 1260 },
        { date: '2026-12-07', consumedKcal: 2000, targetKcal: 1260 },
      ],
      todayTarget: tightTarget,
      weightKg: 80,
    });
    // Solo puede bajar 44 kcal (de 1260 a 1216) sin tocar pisos
    expect(res.adjusted_kcal).toBe(1216);
    expect(res.daily_adjust_kcal).toBe(-44);
    expect(res.protein_g).toBe(160);
    expect(res.fat_g).toBe(64);
    expect(res.adjusted_carbs_g).toBeGreaterThanOrEqual(0);

    // Si la meta ya está en o debajo del piso, no recorta nada
    const belowFloor = computeWeeklyBuffer({
      days: [
        { date: '2026-12-06', consumedKcal: 2000, targetKcal: 1200 },
        { date: '2026-12-07', consumedKcal: 2000, targetKcal: 1200 },
      ],
      todayTarget: { kcal: 1200, protein_g: 160, carbs_g: 0, fat_g: 64 },
      weightKg: 80,
    });
    expect(belowFloor.daily_adjust_kcal).toBe(0);
    expect(belowFloor.adjusted_kcal).toBe(1200);
    expect(belowFloor.protein_g).toBe(160);
    expect(belowFloor.fat_g).toBe(64);
    expect(belowFloor.meaningful).toBe(false);
  });

  it('considera como máximo los últimos 6 días de la ventana rodante', () => {
    const days = Array.from({ length: 8 }, (_, i) => ({
      date: `2026-12-0${i + 1}`,
      // Los primeros 2 días tienen déficit grande, los últimos 6 están en meta
      consumedKcal: i < 2 ? 1200 : 2200,
      targetKcal: 2200,
    }));
    const res = computeWeeklyBuffer({ days, todayTarget: baseTarget, weightKg: 80 });
    expect(res.days_counted).toBe(6);
    expect(res.delta_kcal).toBe(0);
    expect(res.daily_adjust_kcal).toBe(0);
    expect(res.meaningful).toBe(false);
  });
});
