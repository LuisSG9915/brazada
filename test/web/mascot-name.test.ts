import { beforeEach, expect, it } from 'vitest';
import { cacheMascotName, getMascotName, normalizeMascotName } from '../../src/web/mascot-name';

beforeEach(() => localStorage.clear());

it('"Braza" era el nombre predeterminado: se muestra Tali; un nombre propio se respeta', () => {
  expect(normalizeMascotName('Braza')).toBe('Tali');
  expect(normalizeMascotName('  ')).toBe('Tali');
  expect(normalizeMascotName(null)).toBe('Tali');
  expect(normalizeMascotName(' Nutri ')).toBe('Nutri');
});

it('un "Braza" que llega del servidor no se guarda como personalizado', () => {
  cacheMascotName('Braza');
  expect(localStorage.getItem('brazada.mascot_name')).toBeNull();
  localStorage.setItem('brazada.mascot_name', 'Braza');
  expect(getMascotName()).toBe('Tali');
  cacheMascotName('Nutri');
  expect(getMascotName()).toBe('Nutri');
});
