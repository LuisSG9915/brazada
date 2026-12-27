// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { isUxOn, setUxOn, uxFirstMeal, uxMealSaved, uxOnboardingDone, uxReturn, uxStep } from '../../src/web/ux';
import { firstMealBucket, secondsBucket } from '../../src/shared/ux-events';
import { clearLocalData } from '../../src/web/db/local';
import { Privacidad } from '../../src/web/screens/Privacidad';

const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
const sent = () =>
  (fetchMock.mock.calls as unknown as [string, RequestInit][])
    .filter((c) => c[0] === '/api/ux')
    .map((c) => JSON.parse(String(c[1].body)));
const DONE = new Date('2026-12-01T18:00:00Z');
const days = (n: number) => new Date(DONE.getTime() + n * 86_400_000);

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('apagado de fábrica: no manda ni guarda nada', () => {
  expect(isUxOn()).toBe(false);
  uxStep('1');
  uxOnboardingDone(DONE);
  uxFirstMeal();
  uxMealSaved('photo', 1000);
  uxReturn(days(8));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

it('cada cosa se cuenta una vez y solo viaja evento y rango', () => {
  setUxOn(true);
  uxStep('1');
  uxStep('1');
  uxStep('2');
  uxOnboardingDone(DONE);
  uxOnboardingDone(days(1));
  uxFirstMeal(new Date(DONE.getTime() + 600_000));
  uxFirstMeal(days(2));
  uxReturn(days(6));
  uxReturn(days(8));
  uxReturn(days(9));
  expect(sent()).toEqual([
    { event: 'bienvenida', bucket: '1' },
    { event: 'bienvenida', bucket: '2' },
    { event: 'bienvenida', bucket: 'fin' },
    { event: 'primera_comida', bucket: '1h' },
    { event: 'regreso', bucket: '7-13' },
  ]);
});

it('quien ya usaba la app no cuenta como primera comida ni regreso', () => {
  setUxOn(true);
  uxFirstMeal();
  uxReturn();
  uxMealSaved('favorite', 20_000);
  expect(sent()).toEqual([{ event: 'comida_lista', bucket: '16-30' }]);
});

it('apagar o cerrar sesión borra permiso y estado; un fallo de red no lanza', async () => {
  setUxOn(true);
  uxOnboardingDone(DONE);
  setUxOn(false);
  expect(localStorage.length).toBe(0);
  setUxOn(true);
  uxOnboardingDone(DONE);
  await clearLocalData();
  expect(isUxOn()).toBe(false);
  expect(localStorage.getItem('brazada.ux')).toBeNull();
  setUxOn(true);
  vi.stubGlobal('fetch', () => {
    throw new Error('sin red');
  });
  expect(() => uxMealSaved('text', 5)).not.toThrow();
});

it('rangos', () => {
  expect([0, 15_000, 16_000, 61_000, 9e9].map(secondsBucket)).toEqual(['0-15', '0-15', '16-30', '61-120', '300+']);
  expect([1, 5, 48, 100, 999].map((h) => firstMealBucket(h * 3_600_000))).toEqual(['1h', '24h', '3d', '7d', 'despues']);
});

it('la política lo explica igual en la app y en la página pública', () => {
  render(<Privacidad />);
  const app = screen.getByRole('region', { name: /Responsable, finalidades/ }).textContent ?? '';
  const html = readFileSync('public/privacidad.html', 'utf8').replace(/<[^>]+>/g, '');
  for (const re of [
    /Conteos de uso \(opcional\)\. Solo si lo aceptas/,
    /solo totales por semana/,
    /conservamos 180 días/,
    /apagada hasta que la aceptes/,
  ]) {
    expect(app).toMatch(re);
    expect(html).toMatch(re);
  }
  expect(app + html).not.toMatch(/No tenemos finalidades secundarias/);
});
