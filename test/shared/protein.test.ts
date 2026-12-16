import { it, expect } from 'vitest';
import { proteinConflict, proteinsOf, sharesProtein } from '../../src/shared/protein';

const of = (t: string) => [...proteinsOf(t)].sort();

it('reconoce proteínas por palabra completa', () => {
  expect(of('Atún a la mexicana')).toEqual(['atun']);
  expect(of('Fresa con crema')).toEqual([]);
  expect(of('Bistec encebollado')).toEqual(['res']);
  expect(of('Jamón de pavo')).toEqual(['pavo']);
  expect(of('Enchiladas sin carne')).toEqual([]);
  expect(of('Huevos con chorizo')).toEqual(['cerdo', 'huevo']);
  expect(of('Camarones al ajo')).toEqual(['mariscos']);
});

it.each([
  ['Atún a la mexicana', 'Muslo de pollo guisado', true],
  ['Atún a la mexicana', 'Huevos a la mexicana', true],
  ['Guisado de salmón', 'Atún en agua drenado', true],
  ['Chilaquiles con pollo', 'Chilaquiles', false],
  ['Tinga', 'Tinga de pollo', false],
  ['Taco de res', 'Taco de carne', false],
  ['Taco de carne', 'Taco de res con queso', false],
  ['Taco de carne', 'Taco de pollo con queso', true],
  ['Taco de atún', 'Taco de pescado', false],
  ['Huevo con chorizo', 'Huevo cocido', false],
])('conflicto entre "%s" y "%s": %s', (a, b, esperado) => {
  expect(proteinConflict(a, b)).toBe(esperado);
  expect(proteinConflict(b, a)).toBe(esperado);
});

it('sharesProtein exige que ambos mencionen una compatible', () => {
  expect(sharesProtein('Taco de res', 'Taco de carne')).toBe(true);
  expect(sharesProtein('Chilaquiles con pollo', 'Chilaquiles')).toBe(false);
});
