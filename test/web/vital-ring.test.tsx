import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { VitalRing } from '../../src/web/components/VitalRing';
import type { VitalSpec } from '../../src/web/vitals';

const sueno: VitalSpec = {
  id: 'sueno',
  label: 'Sueño',
  value: '90',
  pct: 90,
  href: '/sueno',
  aria: 'Sueño, puntuación 90, ver detalle',
};
const C = 2 * Math.PI * 24;

it('es un enlace accesible con valor y etiqueta visibles', () => {
  render(<VitalRing spec={sueno} />);
  const a = screen.getByRole('link', { name: 'Sueño, puntuación 90, ver detalle' });
  expect(a.getAttribute('href')).toBe('/sueno');
  expect(a.textContent).toContain('90');
  expect(a.textContent).toContain('Sueño');
});

it('dibuja el arco con stroke-dasharray proporcional al porcentaje', () => {
  const { container } = render(<VitalRing spec={sueno} />);
  const arc = container.querySelector('circle[stroke-dasharray]')!;
  const first = Number(arc.getAttribute('stroke-dasharray')!.split(/[ ,]+/)[0]);
  expect(Math.abs(first - 0.9 * C)).toBeLessThan(0.5);
});

it('con 0 % no dibuja arco (el extremo redondeado se vería como un punto)', () => {
  const { container } = render(<VitalRing spec={{ ...sueno, pct: 0, value: '—' }} />);
  expect(container.querySelector('.vital-arc')).toBeNull();
  expect(container.querySelector('.vital-track')).not.toBeNull();
});

it('no usa atributos style (CSP en bloqueo)', () => {
  const { container } = render(<VitalRing spec={sueno} />);
  expect(container.querySelector('[style]')).toBeNull();
});
