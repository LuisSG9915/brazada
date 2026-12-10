import { it, expect } from 'vitest';
import { isValidBarcode, portionCountLabel } from '../../src/shared/barcode';

it('acepta EAN-13, EAN-8 y UPC-A con dígito verificador correcto', () => {
  expect(isValidBarcode('7501000111206')).toBe(true);
  expect(isValidBarcode('96385074')).toBe(true);
  expect(isValidBarcode('036000291452')).toBe(true);
});

it('rechaza dígito verificador incorrecto', () => {
  expect(isValidBarcode('7501000111207')).toBe(false);
  expect(isValidBarcode('036000291453')).toBe(false);
});

it('acepta UPC-E (6 y 8 dígitos) expandido a UPC-A', () => {
  // UPC-E 04252614 ↔ UPC-A 042100005264
  expect(isValidBarcode('04252614')).toBe(true);
  expect(isValidBarcode('425261')).toBe(true);
  expect(isValidBarcode('04252615')).toBe(false);
});

it('rechaza texto, vacío y longitudes inválidas', () => {
  for (const c of ['abc', '', '123', '75010001112060', '750100011120a']) expect(isValidBarcode(c)).toBe(false);
});

it('portionCountLabel pluraliza la primera palabra tras "1 "', () => {
  expect(portionCountLabel('1 pieza', 2)).toBe('2 piezas');
  expect(portionCountLabel('1 rebanada', 3)).toBe('3 rebanadas');
  expect(portionCountLabel('1 pan', 2)).toBe('2 panes');
  expect(portionCountLabel('1 pieza', 0.5)).toBe('½ pieza');
  expect(portionCountLabel('1 pieza', 1)).toBe('1 pieza');
  expect(portionCountLabel('1 taza (240 ml)', 2)).toBe('2 tazas (240 ml)');
});

it('portionCountLabel sin "1 " antepone el número', () => {
  expect(portionCountLabel('porción', 2)).toBe('2 × porción');
});
