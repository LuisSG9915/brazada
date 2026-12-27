import { it, expect } from 'vitest';
import { carbReloadKcal } from '../../src/shared/targets';
import { computeEnergyBalance3d } from '../../src/shared/readiness';

it('carbReloadKcal lee las kcal de recarga del basis y tolera basura', () => {
  expect(carbReloadKcal(JSON.stringify({ carb_reload_kcal: 280 }))).toBe(280);
  expect(carbReloadKcal(JSON.stringify({ bmr: 1600 }))).toBe(0);
  expect(carbReloadKcal('no-json')).toBe(0);
  expect(carbReloadKcal(null)).toBe(0);
});

it('computeEnergyBalance3d marca déficit severo con 3 días a ~70 % y exige al menos 2 días', () => {
  const days = ['2026-12-11', '2026-12-12', '2026-12-13'].map((d) => ({
    local_date: d,
    intake_kcal: 1400,
    target_kcal: 2000,
    intake_protein_g: 90,
    target_protein_g: 140,
  }));
  expect(computeEnergyBalance3d(days, '2026-12-14')?.severe_deficit).toBe(true);
  expect(computeEnergyBalance3d(days.slice(-1), '2026-12-14')).toBeNull();
});
