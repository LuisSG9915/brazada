import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { LocationProvider } from 'preact-iso';

const save = vi.fn(async () => {});
const remove = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
  remove: (...a: any[]) => (remove as any)(...a),
}));

import { TabBar } from '../../src/web/components/TabBar';
import { WATER_EVENT } from '../../src/web/water';

beforeEach(() => {
  save.mockClear();
  history.replaceState(null, '', '/');
});

const mount = () =>
  render(
    <LocationProvider>
      <TabBar />
    </LocationProvider>,
  );

it('muestra las 4 pestañas y marca Hoy como activa', () => {
  mount();
  expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Hoy', 'Descubre', 'Ejercicio', 'Progreso']);
  expect(screen.getByRole('link', { name: 'Hoy' }).getAttribute('aria-current')).toBe('page');
});

it('no aparece en pantallas de formulario', () => {
  history.replaceState(null, '', '/comida/nueva');
  mount();
  expect(screen.queryByRole('navigation', { name: 'Secciones' })).toBeNull();
});

it('el botón + abre la hoja con comida, entreno y agua', () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  expect(screen.getByRole('dialog', { name: 'Registrar' })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Comida/ }).getAttribute('href')).toBe('/comida/nueva');
  expect(screen.getByRole('link', { name: /Entreno/ }).getAttribute('href')).toBe('/entreno/nuevo');
});

it('Agua guarda un water_log, avisa a la pantalla y cierra la hoja', async () => {
  const seen = vi.fn();
  window.addEventListener(WATER_EVENT, seen);
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  fireEvent.click(screen.getByRole('button', { name: '+250 ml de agua' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'water_log',
      expect.objectContaining({ ml: 250, id: expect.any(String), local_date: expect.any(String) }),
    ),
  );
  expect(seen).toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  window.removeEventListener(WATER_EVENT, seen);
});

it('la hoja mueve el foco, lo atrapa con Tab y lo devuelve al cerrar', async () => {
  mount();
  const fab = screen.getByRole('button', { name: 'Registrar' });
  fab.focus();
  fireEvent.click(fab);
  const dialog = screen.getByRole('dialog', { name: 'Registrar' });
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  const items = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
  const first = items[0],
    last = items[items.length - 1];
  last.focus();
  fireEvent.keyDown(window, { key: 'Tab' });
  expect(document.activeElement).toBe(first);
  first.focus();
  fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(fab));
});

it('la hoja de Registrar tiene aria-modal="true" y se cierra con Escape', () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  const dialog = screen.getByRole('dialog', { name: 'Registrar' });
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Registrar' })).toBeNull();
});

it('la hoja ofrece primero foto y dictado de comida, también en un día pasado', () => {
  history.replaceState(null, '', '/?date=2026-12-01');
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  const links = [...screen.getByRole('dialog').querySelectorAll('a')];
  expect(links.slice(0, 2).map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['Foto de comida', '/comida/nueva?captura=foto&date=2026-12-01'],
    ['Dictar comida', '/comida/nueva?captura=voz&date=2026-12-01'],
  ]);
  expect(screen.getByRole('button', { name: 'Dictar entreno o agua' })).toBeTruthy();
});

it('Deshacer en el aviso de agua borra el registro', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  fireEvent.click(screen.getByRole('button', { name: '+250 ml de agua' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
  const id = (save.mock.calls as any[])[0][1].id;
  await waitFor(() => expect(remove).toHaveBeenCalledWith('water_log', id));
  expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
});

it('Peso en el menú + guarda el peso del día y avisa', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Peso' }));
  const input = screen.getByLabelText('Peso de hoy (kg)');
  expect(document.activeElement).toBe(input);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar peso' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/entre 30 kg y 250 kg/);
  expect(save).not.toHaveBeenCalled();
  fireEvent.input(input, { target: { value: '80.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar peso' }));
  expect(await screen.findByText('Peso guardado: 80.5 kg')).toBeTruthy();
  expect(save).toHaveBeenCalledWith(
    'body_metric',
    expect.objectContaining({ weight_kg: 80.5, source: 'manual', local_date: expect.any(String) }),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('en modo suave el menú + no ofrece Peso', () => {
  localStorage.setItem('brazada.gentle_mode', '1');
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  expect(screen.queryByRole('button', { name: 'Peso' })).toBeNull();
  localStorage.removeItem('brazada.gentle_mode');
});

it('Ejercicio es una pestaña: conserva la barra, se marca activa y reemplaza el historial', () => {
  mount();
  const before = history.length;
  fireEvent.click(screen.getByRole('link', { name: 'Ejercicio' }));
  expect(location.pathname).toBe('/entreno/sugerido');
  expect(history.length).toBe(before);
  expect(screen.getByRole('link', { name: 'Ejercicio' }).getAttribute('aria-current')).toBe('page');
});

it('desde una rutina futura del plan, la barra navega y registra en hoy', () => {
  history.replaceState(null, '', '/entreno/sugerido?date=2999-01-01&desde=plan');
  mount();
  expect(screen.getByRole('link', { name: 'Hoy' }).getAttribute('href')).toBe('/');
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  expect(screen.getByRole('link', { name: /Entreno/ }).getAttribute('href')).toBe('/entreno/nuevo');
});

it('los enlaces de la hoja navegan dentro de la app, sin recargar', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
  const link = screen.getByRole('link', { name: 'Comida' });
  expect(fireEvent.click(link)).toBe(false); // el navegador no sigue el enlace por su cuenta
  await waitFor(() => expect(location.pathname).toBe('/comida/nueva'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
