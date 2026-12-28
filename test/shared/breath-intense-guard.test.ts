import { expect, it } from 'vitest';
import { breathCareFrom, CARE_UNREADABLE } from '../../src/shared/breath/care';
import { APNEA_WAIT_MS, apneaWaitMs, intenseAccess } from '../../src/shared/breath/intense-guard';

it('solo entra una persona adulta confirmada y sin condiciones marcadas', () => {
  const libre = breathCareFrom(null);
  expect(intenseAccess('loading', null)).toBe('cargando');
  expect(intenseAccess('loading', libre)).toBe('cargando');
  expect(intenseAccess(true, null)).toBe('cargando');
  expect(intenseAccess(false, null)).toBe('no_adulto');
  expect(intenseAccess(null, libre)).toBe('no_adulto');
  expect(intenseAccess(true, breathCareFrom('["embarazo"]'))).toBe('perfil');
  expect(intenseAccess(true, breathCareFrom('["hipertension"]'))).toBe('perfil');
  expect(intenseAccess(true, CARE_UNREADABLE)).toBe('sin_dato');
  expect(intenseAccess(null, CARE_UNREADABLE)).toBe('sin_dato'); // falló la lectura, no la edad
  expect(intenseAccess(false, CARE_UNREADABLE)).toBe('no_adulto');
  expect(intenseAccess(true, libre)).toBe('ok');
});

it('Apnea espera 30 minutos desde la última práctica de respiración rápida', () => {
  const t = 1_800_000_000_000;
  expect(APNEA_WAIT_MS).toBe(1_800_000);
  expect(apneaWaitMs(null, t)).toBe(0);
  expect(apneaWaitMs(t, t)).toBe(1_800_000);
  expect(apneaWaitMs(t, t + 1_799_000)).toBe(1000);
  expect(apneaWaitMs(t, t + 1_800_000)).toBe(0);
  expect(apneaWaitMs(t + 9e9, t)).toBe(1_800_000); // hora futura: espera acotada
});
