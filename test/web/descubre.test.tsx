import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { Descubre } from '../../src/web/screens/Descubre';

const LINKS: [string, string][] = [
  ['Sonidos para dormir Ruido, olas o lluvia que se apagan solos →', '/sonidos-dormir?desde=descubre'],
  ['Cierra tu día', '/cerrar-dia'],
  ['Preguntar a Tali', '/coach'],
  ['Prueba de ritmo en alberca', '/prueba-css'],
  ['Ciclo menstrual', '/ciclo'],
  ['Medicamentos y suplementos', '/medicamentos?desde=descubre'],
  ['Medidas y fotos', '/medidas?desde=descubre'],
];

it('muestra el título y los dos grupos', () => {
  render(<Descubre />);
  expect(screen.getByRole('heading', { level: 1, name: 'Descubre' })).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Herramientas', 'Tu salud']);
});

it('cada grupo tiene tres elementos, sin cuadros sueltos en una segunda fila', () => {
  const { container } = render(<Descubre />);
  const counts = Array.from(container.querySelectorAll('.discover-grid')).map((g) => g.children.length);
  expect(counts).toEqual([3, 3]);
});

it.each(LINKS)('«%s» es un enlace directo a %s', (name, href) => {
  render(<Descubre />);
  expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(href);
});

it('no repite avances ni ajustes: cada cosa vive en su pestaña', () => {
  const { container } = render(<Descubre />);
  const hrefs = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href') ?? '');
  for (const gone of [
    '/revision',
    '/hallazgos',
    '/plan',
    '/sueno',
    '/respiracion',
    '/checkin',
    '/comida/nueva?captura=foto',
    '/comida/nueva?captura=voz',
  ])
    expect(hrefs).not.toContain(gone);
  expect(hrefs.some((h) => h.startsWith('/perfil'))).toBe(false);
  expect(screen.queryByRole('heading', { name: 'En progreso' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Ajustes útiles' })).toBeNull();
});

it('cada tile enlaza a una descripción que solo oye el lector de pantalla', () => {
  render(<Descubre />);
  const a = screen.getByRole('link', { name: 'Cierra tu día' });
  const desc = document.getElementById(a.getAttribute('aria-describedby')!)!;
  expect(desc.textContent).toMatch(/proteína/i);
  expect(desc.classList.contains('sr')).toBe(true);
});

it('en modo suave no ofrece las medidas del cuerpo', () => {
  localStorage.setItem('brazada.gentle_mode', '1');
  render(<Descubre />);
  expect(screen.queryByRole('link', { name: 'Medidas y fotos' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Ciclo menstrual' })).toBeTruthy();
  localStorage.clear();
});

it('no usa atributos style (CSP en bloqueo)', () => {
  const { container } = render(<Descubre />);
  expect(container.querySelector('[style]')).toBeNull();
});
