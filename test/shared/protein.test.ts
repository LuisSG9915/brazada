import { it, expect } from 'vitest';
import { foodProteins, proteinAskPhrase, proteinConflict, proteinsOf, sharesProtein } from '../../src/shared/protein';

const of = (t: string) => [...proteinsOf(t)].sort();

it('reconoce proteínas por palabra completa', () => {
  expect(of('Atún a la mexicana')).toEqual(['atun']);
  expect(of('Fresa con crema')).toEqual([]);
  expect(of('Bistec encebollado')).toEqual(['res']);
  expect(of('Jamón de pavo')).toEqual(['pavo']);
  expect(of('Enchiladas sin carne')).toEqual([]);
  expect(of('Huevos con chorizo')).toEqual(['cerdo', 'huevo']);
  expect(of('Camarones al ajo')).toEqual(['mariscos']);
  expect(of('Bisteces a la mexicana')).toEqual(['res']);
  expect(of('Bisté encebollado')).toEqual(['res']);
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
  // La palabra genérica no hace compatibles a dos animales distintos.
  ['Carne molida de pavo', 'Carne molida de res', true],
  ['Carne de cerdo en salsa verde', 'Carne de res', true],
  ['Pescado: atún sellado', 'Filete de pescado tilapia', true],
  ['Carne de res', 'Taco de carne', false],
])('conflicto entre "%s" y "%s": %s', (a, b, esperado) => {
  expect(proteinConflict(a, b)).toBe(esperado);
  expect(proteinConflict(b, a)).toBe(esperado);
});

it('sharesProtein exige que ambos mencionen una compatible', () => {
  expect(sharesProtein('Taco de res', 'Taco de carne')).toBe(true);
  expect(sharesProtein('Chilaquiles con pollo', 'Chilaquiles')).toBe(false);
});

it.each([
  ['no es pollo', []],
  ['no pollo', []],
  ['ni pollo ni res', []],
  ['no es carne de res', []],
  ['no es pechuga de pollo', []],
  ['no, es pollo', ['pollo']],
  ['no es atún es pollo', ['pollo']],
  ['no es pollo, es atún', ['atun']],
  ['no solo pollo', ['pollo']],
  ['Muslo sin piel de pollo', ['pollo']],
  ['pechuga de pavo, no pollo', ['pavo']],
])('negación: "%s"', (text, expected) => {
  expect(of(text)).toEqual(expected);
});

it('los alias suman animales concretos, no palabras genéricas', () => {
  const tilapia = foodProteins('Tilapia cocida', 'tilapia pescado mojarra');
  expect(proteinConflict('Mojarra frita', tilapia)).toBe(false);
  expect(sharesProtein('Mojarra frita', tilapia)).toBe(true);
  expect(proteinConflict('Atún sellado', tilapia)).toBe(true);
  // Un alias más concreto no le quita al nombre su palabra genérica.
  expect(proteinConflict('Taco de cerdo', foodProteins('Taco de carne', 'taco de bistec'))).toBe(false);
  expect(proteinConflict('Pollo asado', foodProteins('Pavo asado', 'pechuga'))).toBe(true);
  // Si el nombre no dice proteína, cuentan todos los alias.
  expect([...foodProteins('Guisado de la casa', 'pescado')]).toEqual(['pescado']);
});

it('la frase de pregunta vive en un solo lugar (la generan y la reconocen con ella)', () => {
  expect(proteinAskPhrase('Pollo guisado')).toBe('¿Es correcto «Pollo guisado»? Si no, escribe qué es.');
});
