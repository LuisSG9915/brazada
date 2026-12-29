import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import type { DayActivity, DayPlanEntry } from '../../src/shared/training-profile';
import type { SessionRow, WeekAdjustment } from '../../src/shared/week-plan';

const apply = vi.hoisted(() => vi.fn());
vi.mock('../../src/web/db/week-plan', async (orig) => ({ ...(await orig<any>()), applyAdjustment: apply }));

import { PlanVsDone } from '../../src/web/components/PlanVsDone';
import type { WeekCheck } from '../../src/web/db/week-plan';

const MONDAY = '2027-01-11';
const SUNDAY = '2027-01-17';
const e = (activity: DayActivity, minutes = 60): DayPlanEntry => ({ activity, minutes, coach: false });
const WEEK = [e('gimnasio'), e('descanso'), e('natacion'), e('descanso'), e('gimnasio'), e('carrera', 30), e('bici')];
const row = (d: number, status: SessionRow['status'], by?: [number, string]): SessionRow => ({
  date: addDays(MONDAY, d),
  entry: WEEK[d]!,
  status,
  workout: by ? { id: `w${d}`, date: addDays(MONDAY, by[0]), activity: by[1], rpe: 5 } : null,
});
const MOVE: WeekAdjustment = { kind: 'mover', from: 2, to: 3, entry: e('natacion') };
const check = (over: Partial<WeekCheck> = {}): WeekCheck => ({
  monday: MONDAY,
  sunday: SUNDAY,
  exact: true,
  week: WEEK,
  adjustment: MOVE,
  view: {
    rows: [
      row(0, 'hecho', [0, 'fuerza']),
      row(2, 'movido', [3, 'natacion']),
      row(4, 'otra', [4, 'bici']),
      row(5, 'falta'),
      row(6, 'pendiente'),
    ],
    extras: [{ id: 'x', local_date: SUNDAY, kind: 'sport', activity: 'caminata', duration_min: 30 }],
    done: 3,
    total: 5,
  },
  ...over,
});
const onChanged = vi.fn();
const show = (over: Partial<WeekCheck> = {}, today = SUNDAY) =>
  render(<PlanVsDone check={check(over)} today={today} onChanged={onChanged} />);
const card = () => screen.getByLabelText('Planeado y hecho').textContent!;
/** Un toque, y lo que tarda en pintarse el resultado. */
const tap = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
};
const online = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true });

beforeEach(() => {
  localStorage.clear();
  apply.mockReset();
  onChanged.mockReset();
  online(true);
});
afterEach(cleanup);

describe('planeado y hecho', () => {
  it('cuenta y nombra cada sesión, sin reproches', () => {
    const { container } = show();
    for (const t of [
      '3 de 5',
      'Hecho',
      'La hiciste el jueves',
      'Hiciste bici',
      'No se hizo',
      'Hoy',
      'También: caminata el domingo',
    ])
      expect(card()).toContain(t);
    expect(container.querySelector('.alert, .error, .banner-alert')).toBeNull();
  });

  it('lo de los próximos días falta, no es de hoy', () => {
    show({}, '2027-01-15');
    expect(card()).toContain('Falta');
  });

  it('dice de qué semana habla y si sigue en curso', () => {
    show();
    expect(card()).toContain('Lunes a domingo · 11 ene – 17 ene');
    expect(card()).not.toContain('en curso');
    cleanup();
    show({}, '2027-01-14');
    expect(card()).toContain('Lunes a domingo · 11 ene – 17 ene · en curso');
  });

  it('avisa si usa la semana de ahora', () => {
    show();
    expect(card()).not.toContain('Según tu semana de ahora');
    cleanup();
    show({ exact: false, adjustment: null });
    expect(card()).toContain('Según tu semana de ahora');
  });

  it('sin semana configurada invita a elegir los días', () => {
    show({ view: null, adjustment: null });
    expect(card()).toContain('Elige tus días y aquí verás cómo te fue');
    expect(screen.getByRole('link').getAttribute('href')).toBe('/perfil/entrenamiento');
  });
});

describe('propuesta', () => {
  it.each<[WeekAdjustment, string]>([
    [MOVE, 'Pasar natación del miércoles al jueves'],
    [{ kind: 'bajar', day: 4, entry: WEEK[4]!, before: 5, after: 4 }, 'Pasar de 5 a 4 días: descansar el viernes'],
    [{ kind: 'subir', day: 5, entry: WEEK[5]!, minutes: 45 }, '15 minutos más el sábado'],
  ])('%o', (adjustment, text) => {
    show({ adjustment });
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aplicar a mi semana' })).toBeTruthy();
  });

  it('sin cambios lo dice y no pide nada; sin historial no dice nada', () => {
    show({ adjustment: { kind: 'nada' } });
    expect(card()).toContain('Tu semana te está funcionando. Sin cambios.');
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    show({ adjustment: null });
    expect(card()).not.toContain('Sin cambios');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('un toque la aplica una sola vez aunque se toque dos', async () => {
    let done!: (r: unknown) => void;
    apply.mockImplementation(() => new Promise((r) => (done = r)));
    show();
    const button = screen.getByRole('button', { name: 'Aplicar a mi semana' }) as HTMLButtonElement;
    fireEvent.click(button);
    fireEvent.click(button);
    await act(async () => {});
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(WEEK, MOVE, SUNDAY);
    expect(button.disabled).toBe(true);
    await act(async () => done({ ok: true, undo: vi.fn() }));
    expect(screen.getByRole('status').textContent).toContain('Listo, desde mañana');
  });

  it('el lunes el cambio vale desde esta semana', async () => {
    apply.mockResolvedValue({ ok: true, undo: vi.fn() });
    show({}, '2027-01-18');
    await tap('Aplicar a mi semana');
    expect(screen.getByRole('status').textContent).toContain('Listo, desde esta semana');
  });

  it('«Deshacer» sigue ahí aunque la revisión se vuelva a leer sin propuesta', async () => {
    const undo = vi.fn(async () => 'ok');
    apply.mockResolvedValue({ ok: true, undo });
    const v = show();
    const before = screen.getByRole('list').textContent;
    await tap('Aplicar a mi semana');
    expect(onChanged).not.toHaveBeenCalled();
    v.rerender(<PlanVsDone check={check({ adjustment: null })} today={SUNDAY} onChanged={onChanged} />);
    expect(screen.getByRole('status').textContent).toContain('Listo, desde mañana');
    expect(screen.getByRole('list').textContent).toBe(before);
    await tap('Deshacer');
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toContain('Tu semana quedó como estaba');
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('si la semana cambió en otro teléfono lo dice y la vuelve a leer', async () => {
    apply.mockResolvedValue({ ok: false, reason: 'cambio' });
    show();
    await tap('Aplicar a mi semana');
    expect(card()).toContain('Tu semana cambió en otro teléfono. La volvimos a revisar.');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('sin red, al aplicar y al deshacer, se puede reintentar', async () => {
    apply.mockResolvedValueOnce({ ok: false, reason: 'sin_red' });
    show();
    await tap('Aplicar a mi semana');
    expect(card()).toContain('Necesitas conexión para cambiar tu semana.');
    const undo = vi.fn().mockResolvedValueOnce('sin_red').mockResolvedValueOnce('ok');
    apply.mockResolvedValueOnce({ ok: true, undo });
    await tap('Aplicar a mi semana');
    expect(card()).not.toContain('Necesitas conexión');
    await tap('Deshacer');
    expect(card()).toContain('Necesitas conexión para cambiar tu semana.');
    await tap('Deshacer');
    expect(card()).toContain('Tu semana quedó como estaba');
  });

  it('un error del servidor no culpa a la conexión', async () => {
    apply.mockResolvedValue({ ok: false, reason: 'error' });
    show();
    await tap('Aplicar a mi semana');
    expect(card()).toContain('No se pudo cambiar tu semana. Inténtalo de nuevo.');
    expect(card()).not.toContain('conexión');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('al deshacer, si cambió en otro teléfono, no dice que quedó como estaba', async () => {
    apply.mockResolvedValue({ ok: true, undo: async () => 'cambio' });
    show();
    await tap('Aplicar a mi semana');
    await tap('Deshacer');
    expect(card()).toContain('Tu semana cambió en otro teléfono');
    expect(card()).not.toContain('quedó como estaba');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('sin conexión el botón sale desactivado, y se activa al volver', async () => {
    online(false);
    show();
    const button = screen.getByRole('button', { name: 'Aplicar a mi semana' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(card()).toContain('Necesitas conexión para cambiar tu semana.');
    online(true);
    await act(async () => void window.dispatchEvent(new Event('online')));
    expect(button.disabled).toBe(false);
  });

  it('«Ahora no» la oculta y sigue oculta al volver', async () => {
    show();
    await tap('Ahora no');
    expect(screen.queryByText('Pasar natación del miércoles al jueves')).toBeNull();
    cleanup();
    show();
    expect(screen.queryByText('Pasar natación del miércoles al jueves')).toBeNull();
    expect(card()).toContain('3 de 5');
  });
});
