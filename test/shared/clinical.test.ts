import { it, expect } from 'vitest';
import {
  hasPregnancyOrLactation,
  matchesAllergens,
  mayContainAllergens,
  parseAllergies,
  parseConditions,
  serializeAllergies,
  serializeConditions,
} from '../../src/shared/clinical';
import { dailyTargets } from '../../src/shared/targets';
import { goalBlockedReason } from '../../src/shared/safety';

it('parsea y serializa solo claves válidas, sin duplicados', () => {
  expect(parseAllergies('["leche","leche","inventada",3]')).toEqual(['leche']);
  expect(parseAllergies('no-json')).toEqual([]);
  expect(parseAllergies(null)).toEqual([]);
  expect(parseConditions('["embarazo","renal"]')).toEqual(['embarazo', 'renal']);
  expect(serializeAllergies(['leche', 'x', 'leche'])).toBe('["leche"]');
  expect(serializeAllergies([])).toBeNull();
  expect(serializeConditions(['lactancia'])).toBe('["lactancia"]');
});

it('detecta alérgenos por palabra completa y plural', () => {
  expect(matchesAllergens('Queso panela', ['leche'])).toEqual(['leche']);
  expect(matchesAllergens('Pan tostado', ['trigo'])).toEqual(['trigo']);
  expect(matchesAllergens('Panela', ['trigo'])).toEqual([]);
  expect(matchesAllergens('Huevos revueltos', ['huevo'])).toEqual(['huevo']);
  expect(matchesAllergens('Camarones al ajillo', ['mariscos'])).toEqual(['mariscos']);
  expect(matchesAllergens('Manzana', ['leche', 'nueces'])).toEqual([]);
});

it('embarazo y lactancia bloquean objetivos de déficit', () => {
  expect(hasPregnancyOrLactation(['embarazo'])).toBe(true);
  expect(hasPregnancyOrLactation(['lactancia'])).toBe(true);
  expect(hasPregnancyOrLactation(['diabetes'])).toBe(false);
  expect(goalBlockedReason('perder', { age: 30, edScreenPositive: false, pregnantOrLactating: true })).toBe('embarazo');
  expect(goalBlockedReason('recomposicion', { age: 30, edScreenPositive: false, pregnantOrLactating: true })).toBe(
    'embarazo',
  );
  expect(goalBlockedReason('perder', { age: 30, edScreenPositive: false, pregnantOrLactating: false })).toBeNull();
});

it('dailyTargets ignora el déficit si hay embarazo o lactancia', () => {
  const t = dailyTargets({
    profile: { sex: 'F', heightCm: 165, goal: 'perder', protein_g_per_kg: 1.8, conditions: '["embarazo"]' },
    weightKg: 65,
    age: 30,
    workouts: [],
  });
  expect(t.basis).toMatchObject({
    goal_requested: 'perder',
    goal_effective: 'mantener',
    safety_override: true,
    goal_adjust: 0,
  });
});

it('avisa de platillos que suelen llevar el alérgeno sin decirlo en su nombre', () => {
  const all = ['leche', 'huevo', 'trigo', 'cacahuate', 'nueces', 'pescado', 'mariscos'];
  expect(mayContainAllergens('Mazapán', all)).toContain('cacahuate');
  expect(mayContainAllergens('Flan napolitano', all)).toEqual(expect.arrayContaining(['leche', 'huevo']));
  expect(mayContainAllergens('Hot cakes', all)).toEqual(expect.arrayContaining(['leche', 'huevo', 'trigo']));
  expect(mayContainAllergens('Ceviche', all)).toEqual(expect.arrayContaining(['pescado', 'mariscos']));
  expect(mayContainAllergens('Pollo en mole', ['cacahuate'])).toEqual(['cacahuate']);
  expect(mayContainAllergens('Manzana', all)).toEqual([]);
  expect(mayContainAllergens('Huevo cocido', ['huevo'])).toEqual([]);
});
