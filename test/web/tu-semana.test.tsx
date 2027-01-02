// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { defaultTrainingProfile, type TrainingProfile } from '../../src/shared/training-profile';
import { TrainingProfileForm } from '../../src/web/components/TrainingProfileForm';

afterEach(cleanup);

let current: Omit<TrainingProfile, 'updated_at'>;
function Host() {
  const base = defaultTrainingProfile();
  const [v, setV] = useState<Omit<TrainingProfile, 'updated_at'>>({
    ...base,
    activities: ['natacion', 'gimnasio'],
    week: base.week.map((d, i) =>
      i === 0
        ? { ...d, activity: 'natacion', minutes: 45, coach: true }
        : i === 1
          ? { ...d, activity: 'gimnasio', minutes: 60, coach: false, combine: 'cuerda' }
          : { ...d, activity: 'descanso', coach: false },
    ),
  });
  current = v;
  return <TrainingProfileForm value={v} onChange={setV} step={3} />;
}
const day = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

it('la semana se lee de un vistazo, sin controles abiertos', () => {
  render(<Host />);
  expect(screen.getByText('Toca un día para cambiarlo.')).toBeTruthy();
  expect(screen.queryAllByRole('combobox')).toHaveLength(0);
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  expect(day('Lunes').textContent).toBe('LunesNatación · 45 min · con entrenador');
  expect(day('Martes').textContent).toBe('MartesGimnasio · 60 min · pesas + cuerda');
  expect(day('Miércoles').textContent).toBe('MiércolesDescanso');
});

it('se abre un día a la vez y el resumen sigue lo que se cambia', () => {
  render(<Host />);
  fireEvent.click(day('Lunes'));
  expect(day('Lunes').getAttribute('aria-expanded')).toBe('true');
  fireEvent.change(screen.getByLabelText('Lunes: minutos'), { target: { value: '90' } });
  expect(current.week[0].minutes).toBe(90);
  expect(day('Lunes').textContent).toContain('90 min');
  fireEvent.click(day('Miércoles'));
  expect(screen.queryByLabelText('Lunes: minutos')).toBeNull();
  expect(screen.getByLabelText('Miércoles: actividad')).toBeTruthy();
  fireEvent.click(day('Miércoles'));
  expect(screen.queryAllByRole('combobox')).toHaveLength(0);
});

it('al abrir un día lo deja a la vista, aunque se cierre uno de arriba', () => {
  const seen: unknown[] = [];
  const before = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element, o?: unknown) {
    seen.push([this.textContent, o]);
  };
  try {
    render(<Host />);
    expect(seen).toHaveLength(0);
    fireEvent.click(day('Martes'));
    expect(seen).toHaveLength(1);
    expect(String((seen[0] as unknown[])[0])).toMatch(/^Martes/);
    expect((seen[0] as unknown[])[1]).toEqual({ block: 'nearest' });
  } finally {
    Element.prototype.scrollIntoView = before;
  }
});
