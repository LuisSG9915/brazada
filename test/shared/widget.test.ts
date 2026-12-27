import { it, expect } from 'vitest';
import { widgetJson, widgetPayload, type WidgetInput } from '../../src/shared/widget';

const input = (over: Partial<WidgetInput> = {}): WidgetInput => ({
  date: '2026-12-17',
  tz: 'America/Mexico_City',
  kcalRemaining: 906.4,
  proteinRemainingG: 38.26,
  waterMl: 750.6,
  waterTargetMl: 3342.2,
  streak: 3,
  mascotLevel: 2,
  energyScore: 72.6,
  energyLevel: 'normal',
  kcalTarget: 2156.4,
  proteinTargetG: 136.04,
  mood: 'swim',
  gear: ['headband', 'coffee'],
  ...over,
});

it('arma el payload con redondeos estables para el widget', () => {
  const p = widgetPayload(input(), '2026-12-17T12:00:00.000Z');
  expect(p).toEqual({
    date: '2026-12-17',
    tz: 'America/Mexico_City',
    kcal_remaining: 906,
    protein_remaining_g: 38.3,
    water_ml: 751,
    water_target_ml: 3342,
    streak: 3,
    level: 2,
    energy: 73,
    energy_level: 'normal',
    kcal_target: 2156,
    protein_target_g: 136,
    mood: 'swim',
    gear: ['headband', 'coffee'],
    gentle: false,
    updated_at: '2026-12-17T12:00:00.000Z',
  });
});

it('modo suave: sin kcal ni racha en el widget', () => {
  const p = widgetPayload(input({ gentle: true }));
  expect(p).toMatchObject({ gentle: true, kcal_remaining: null, kcal_target: null, streak: 0 });
  expect(p.protein_remaining_g).toBe(38.3);
});

it('sin meta ni energía los campos quedan en null', () => {
  const p = widgetPayload(
    input({ kcalRemaining: null, proteinRemainingG: null, waterTargetMl: null, energyScore: null, energyLevel: null }),
  );
  expect(p.kcal_remaining).toBeNull();
  expect(p.protein_remaining_g).toBeNull();
  expect(p.water_target_ml).toBeNull();
  expect(p.energy).toBeNull();
  expect(p.energy_level).toBeNull();
});

it('acota valores imposibles: nivel 1–5, energía 0–100, agua y racha no negativas', () => {
  const p = widgetPayload(input({ mascotLevel: 9, energyScore: 140, waterMl: -5, streak: -2 }));
  expect(p.level).toBe(6);
  expect(p.energy).toBe(100);
  expect(p.water_ml).toBe(0);
  expect(p.streak).toBe(0);
  const low = widgetPayload(input({ mascotLevel: -3, energyScore: -10 }));
  expect(low.level).toBe(1);
  expect(low.energy).toBe(0);
});

it('kcal negativas (meta superada) se conservan para que el widget lo celebren', () => {
  const p = widgetPayload(input({ kcalRemaining: -120.6, proteinRemainingG: -4.4 }));
  expect(p.kcal_remaining).toBe(-121);
  expect(p.protein_remaining_g).toBe(-4.4);
});

it('widgetJson serializa el payload completo', () => {
  const p = widgetPayload(input(), '2026-12-17T12:00:00.000Z');
  expect(JSON.parse(widgetJson(p))).toEqual(p);
});

it('sin meta, o con meta 0, no hay barra que calcular', () => {
  const p = widgetPayload(input({ kcalTarget: null, proteinTargetG: 0 }));
  expect(p.kcal_target).toBeNull();
  expect(p.protein_target_g).toBeNull();
});

it('con energía baja Tali descansa, salvo que ya tenga sueño', () => {
  expect(widgetPayload(input({ energyLevel: 'baja', mood: 'strong' })).mood).toBe('rest');
  expect(widgetPayload(input({ energyLevel: 'baja', mood: 'sleepy' })).mood).toBe('sleepy');
});
