import { it, expect } from 'vitest';
import { render } from '@testing-library/preact';
import { useRouteAnnouncer } from '../../src/web/a11y';
import { checkinSummary, setCheckinResult, takeCheckinResult } from '../../src/web/checkin-result';

function Screen({ path }: { path: string }) {
  useRouteAnnouncer(path);
  return (
    <main>
      <h1>Progreso</h1>
    </main>
  );
}

it('al cambiar de ruta pone el título con el h1 y mueve el foco a él', async () => {
  const { rerender } = render(<Screen path="/" />);
  await new Promise((r) => setTimeout(r, 120));
  expect(document.title).toBe('Progreso · Tali Fitness');
  rerender(<Screen path="/progreso" />);
  await new Promise((r) => setTimeout(r, 120));
  expect(document.activeElement?.tagName).toBe('H1');
});

it('resumen del check-in: cansancio, dolor con lado y todo bien', () => {
  expect(checkinSummary({ sleep: 6, energy: 4, pain: false, painZones: [] })).toBe(
    'Hoy conviene una sesión suave y con calma.',
  );
  expect(checkinSummary({ sleep: 2, energy: 2, pain: true, painZones: ['Hombro izq.'] })).toBe(
    'Cuidaremos hombro izq. en tu sugerencia de hoy.',
  );
  expect(checkinSummary({ sleep: 2, energy: 4, pain: false, painZones: [] })).toBe(
    'Todo en orden: hoy puedes entrenar con normalidad.',
  );
});

it('el resumen se lee una sola vez', () => {
  setCheckinResult('hola');
  expect(takeCheckinResult()).toBe('hola');
  expect(takeCheckinResult()).toBeNull();
});
