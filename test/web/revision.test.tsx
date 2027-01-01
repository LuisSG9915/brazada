import 'fake-indexeddb/auto';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';

const END = '2026-12-13';
const days = Array.from({ length: 28 }, (_, i) => ({
  date: addDays(END, i - 27),
  kcal: i >= 21 ? 2000 : 0,
  protein_g: i >= 21 ? 140 : 0,
  meals: i >= 21 ? 3 : i >= 18 ? 1 : 0,
  workouts: i === 22 ? 1 : 0,
}));
const progress = {
  end: END,
  days,
  targets: { kcal: 2100, protein_g: 140 },
  weights: [],
  totals: { logged_days: 14, workouts: 1, swim_m: 0 },
};
let reply: (path: string) => Promise<any>;
const asked: string[] = [];
vi.mock('../../src/web/api', () => ({
  apiJson: (path: string) => {
    asked.push(path);
    return reply(path);
  },
  apiFetch: vi.fn(),
}));
import { Revision } from '../../src/web/screens/Revision';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  reply = async () => progress;
  await Promise.all([localDb.meta.clear(), localDb.table('wellness').clear(), localDb.table('workout').clear()]);
});

it('muestra destacados, números con comparación y el consejo', async () => {
  render(<Revision />);
  expect(await screen.findByText('Registraste comida 7 de 7 días')).toBeTruthy();
  expect(screen.getByText('Llegaste al 90 % o más de tu proteína 7 días')).toBeTruthy();
  expect(screen.getByText(/4 más que la anterior/)).toBeTruthy();
  expect(screen.getByLabelText('Para la próxima semana').textContent).toMatch(/Vas muy bien|entreno/);
  expect(screen.getByRole('link', { name: 'Volver' }).getAttribute('href')).toBe('/progreso');
});

/** Simula teléfono sin señal (navigator.onLine) durante una prueba. */
const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true });

it('sin conexión y sin caché: pide abrir Progreso con señal', async () => {
  setOnline(false);
  reply = async () => {
    throw new Error('offline');
  };
  render(<Revision />);
  expect(await screen.findByText('Sin conexión')).toBeTruthy();
  setOnline(true);
});

it('muestra el estado del TDEE adaptativo cuando viene en el progreso', async () => {
  reply = async () => ({
    ...progress,
    tdee_status: {
      confidence: 'media',
      valid_weeks: 3,
      is_adaptive: true,
      tdee_kcal: 2480,
      week_logged_days: 5,
      week_weigh_ins: 1,
      min_logged_days: 5,
      min_weigh_ins: 2,
    },
  });
  render(<Revision />);
  const card = await screen.findByLabelText('Calibración de calorías');
  expect(card.textContent).toMatch(/Metas calibradas · confianza media/);
  expect(card.textContent).toMatch(/Te falta 1 pesaje esta semana/);
});

it('muestra sueño promedio, metros nadados, tendencia de peso EMA y acción sugerida', async () => {
  await localDb.table('wellness').put({ id: '2026-12-10', local_date: '2026-12-10', sleep_h: 6.0 });
  await localDb.table('wellness').put({ id: '2026-12-12', local_date: '2026-12-12', sleep_h: 6.4 });
  await localDb
    .table('workout')
    .put({ id: 'sw_loc', local_date: '2026-12-11', kind: 'swim', distance_m: 2000, duration_min: 50 });
  reply = async () => ({
    ...progress,
    weights: [
      { date: '2026-12-01', kg: 80 },
      { date: '2026-12-12', kg: 79.2 },
    ],
  });

  render(<Revision />);
  const numbers = await screen.findByLabelText('Números');
  expect(numbers.textContent).toMatch(/Natación.*2000 m/);
  expect(numbers.textContent).toMatch(/Sueño promedio.*6 h 12 min/);
  expect(numbers.textContent).toMatch(/Tendencia de peso/);
  const next = screen.getByLabelText('Para la próxima semana');
  expect(next.textContent).toMatch(/Acción sugerida:/);
  expect(next.textContent).toMatch(/Acuéstate 30 minutos antes/);
});

describe('fechas y semanas sin comida', () => {
  const at = (date: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${date}T12:00:00`));
    asked.length = 0;
  };
  afterEach(() => {
    vi.useRealTimers();
    setOnline(true);
    localStorage.clear();
  });
  /** 28 días hasta `end`; los entrenos, por fecha. */
  const until = (end: string, workouts: string[] = [], meals = 0) => ({
    ...progress,
    end,
    days: Array.from({ length: 28 }, (_, i) => {
      const date = addDays(end, i - 27);
      return { date, kcal: 0, protein_g: 0, meals, workouts: workouts.includes(date) ? 1 : 0 };
    }),
  });
  const serve = (workouts: string[] = [], meals = 0) => {
    reply = async (path) => {
      const end = /progress\/(.+)$/.exec(path)?.[1];
      return end ? until(end, workouts, meals) : { lines: null };
    };
  };
  const section = async (name: string) => (await screen.findByLabelText(name)).textContent!;

  it.each([
    ['2026-12-29', 'Últimos 7 días · 23 dic – 29 dic', 'Lunes a domingo · 28 dic – 3 ene · en curso'],
    ['2026-12-27', 'Semana · 21 dic – 27 dic', 'Lunes a domingo · 21 dic – 27 dic'],
    ['2026-12-28', 'Semana · 21 dic – 27 dic', 'Lunes a domingo · 21 dic – 27 dic'],
  ])('%s: cada bloque dice sus fechas', async (today, numbers, plan) => {
    at(today);
    serve(['2026-12-24']);
    render(<Revision />);
    expect(await section('Números')).toContain(numbers);
    expect(await section('Planeado y hecho')).toContain(plan);
  });

  it('el lunes pide la semana que terminó y no la guarda como la última', async () => {
    at('2026-12-28');
    serve(['2026-12-21']);
    render(<Revision />);
    expect(await screen.findByText('1 entreno en 1 día')).toBeTruthy();
    expect(asked).toContain('/api/progress/2026-12-27');
    expect(await localDb.meta.get('progress:last')).toBeUndefined();
  });

  it('el lunes sin conexión usa lo guardado, sin contar hoy', async () => {
    at('2026-12-28');
    await localDb.meta.put({ key: 'progress:last', value: until('2026-12-28', ['2026-12-21', '2026-12-28']) });
    reply = async () => {
      throw new Error('offline');
    };
    render(<Revision />);
    expect(await screen.findByText('1 entreno en 1 día')).toBeTruthy();
    expect(await section('Números')).toContain('21 dic – 27 dic');
  });

  it('sin comidas no habla de comida', async () => {
    at('2026-12-27');
    reply = async (path) => {
      const end = /progress\/(.+)$/.exec(path)?.[1];
      return end
        ? {
            ...until(end, ['2026-12-22', '2026-12-24']),
            tdee_status: {
              confidence: 'baja',
              valid_weeks: 0,
              is_adaptive: false,
              tdee_kcal: 2300,
              week_logged_days: 0,
              week_weigh_ins: 0,
              min_logged_days: 5,
              min_weigh_ins: 2,
            },
          }
        : { lines: null };
    };
    const { container } = render(<Revision />);
    expect(await screen.findByText('2 entrenos en 2 días')).toBeTruthy();
    container.querySelector('.week-planner')!.remove(); // el editor de metas sí ofrece metas de comida
    expect(container.textContent).not.toMatch(/comida|proteína|calorías|kcal|días registrados/i);
  });

  it('si los entrenos están en el teléfono y aún no en el servidor, no dice que no hay nada', async () => {
    at('2026-12-27');
    serve();
    localStorage.setItem(
      'brazada.training_profile',
      JSON.stringify({
        activities: ['gimnasio'],
        equipment: { natacion: [], gimnasio: [], casa: [] },
        week: days.slice(0, 7).map((_, i) => ({
          activity: i === 0 || i === 2 ? 'gimnasio' : 'descanso',
          minutes: 60,
          coach: false,
        })),
      }),
    );
    await localDb
      .table('workout')
      .put({ id: 'w1', local_date: '2026-12-21', kind: 'gym', activity: 'fuerza', duration_min: 40 });
    render(<Revision />);
    expect(await screen.findByText('Hiciste 1 de 2 sesiones de tu semana')).toBeTruthy();
    expect(screen.queryByText(/Todavía no hay nada/)).toBeNull();
    expect(screen.queryByText(/Agenda un entreno corto/)).toBeNull();
  });

  it('si llegan entrenos con la pantalla abierta, vuelve a comparar', async () => {
    at('2026-12-27');
    serve(['2026-12-21']);
    localStorage.setItem(
      'brazada.training_profile',
      JSON.stringify({
        activities: ['gimnasio'],
        equipment: { natacion: [], gimnasio: [], casa: [] },
        week: Array.from({ length: 7 }, (_, i) => ({
          activity: i === 0 ? 'gimnasio' : 'descanso',
          minutes: 60,
          coach: false,
        })),
      }),
    );
    render(<Revision />);
    expect(await section('Planeado y hecho')).toContain('No se hizo');
    await localDb
      .table('workout')
      .put({ id: 'w1', local_date: '2026-12-21', kind: 'gym', activity: 'fuerza', duration_min: 40 });
    window.dispatchEvent(new Event('brazada:data-pulled'));
    expect(await screen.findByText('✓ Hecho')).toBeTruthy();
  });

  it('una semana con solo sueño lo cuenta en el resumen', async () => {
    at('2026-12-27');
    serve();
    await localDb.table('wellness').put({ id: '2026-12-26', local_date: '2026-12-26', sleep_h: 7 });
    render(<Revision />);
    expect(await screen.findByText('Dormiste 7 h en promedio')).toBeTruthy();
  });

  it('una semana vacía lo dice, y deja metas y reflexión', async () => {
    at('2026-12-27');
    serve();
    render(<Revision />);
    expect(
      await screen.findByText('Todavía no hay nada de esta semana. Tus metas y tu reflexión siguen aquí.'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Números')).toBeNull();
    expect(screen.getByText('Tu reflexión')).toBeTruthy();
    expect(screen.getByText('Tus metas para la próxima semana')).toBeTruthy();
  });
});
