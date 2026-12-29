import 'fake-indexeddb/auto';
import { it, expect, beforeEach, afterEach, describe, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/preact';
import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';
import { Sueno } from '../../src/web/screens/Sueno';

const stages = [
  ['light', '2026-12-09T06:00:00Z', '2026-12-09T07:10:00Z'],
  ['awake', '2026-12-09T07:10:00Z', '2026-12-09T07:20:00Z'],
  ['deep', '2026-12-09T07:20:00Z', '2026-12-09T08:10:00Z'],
  ['rem', '2026-12-09T08:10:00Z', '2026-12-09T09:00:00Z'],
];
const put = (over: Record<string, unknown> = {}) =>
  localDb.table('wellness').put({
    id: todayLocal(),
    local_date: todayLocal(),
    sleep_h: 3,
    bed_time: '00:00',
    wake_time: '03:00',
    awakenings: 1,
    sleep_stages: JSON.stringify(stages),
    updated_at: '2026-12-09T10:00:00Z',
    ...over,
  });

beforeEach(async () => {
  await localDb.table('wellness').clear();
  window.history.replaceState({}, '', '/sueno');
});
afterEach(() => {
  vi.useRealTimers();
});

it('muestra hipnograma y minutos por fase', async () => {
  await put();
  render(<Sueno />);
  await waitFor(() => expect(screen.getByRole('img', { name: /Hipnograma/ })).toBeTruthy());
  expect(screen.getByText('3 h')).toBeTruthy();
  expect(screen.getByText(/1 despertar$/)).toBeTruthy();
  expect(screen.getAllByText('Profundo')).toHaveLength(2); // leyenda + tarjeta
  expect(screen.getAllByText('50 min')).toHaveLength(2); // profundo y REM
  expect(screen.getByRole('img', { name: /Profundo 28 %/ })).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('img', { name: /Puntuación \d+ de 100/ })).toBeTruthy());
  expect(screen.getByText('Duración')).toBeTruthy();
  // 3 h dormidas: bajo; profundo 28 %: alto
  expect(screen.getByRole('img', { name: 'Duración del sueño: Bajo' })).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Profundo: Alto' })).toBeTruthy();
});

it('FC en reposo y VFC se comparan con tu línea base (≥7 noches previas)', async () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
  for (let n = 1; n <= 8; n++)
    await put({ id: day(n), local_date: day(n), resting_hr: 58 + (n % 3), hrv_ms: 40 + (n % 4), sleep_stages: null });
  await put({ id: day(9), local_date: day(9), resting_hr: 75, hrv_ms: 41, sleep_stages: null });
  window.history.replaceState({}, '', '/sueno?date=2026-12-09');
  render(<Sueno />);
  await waitFor(() => expect(screen.getByRole('img', { name: 'FC en reposo: Alto' })).toBeTruthy());
  expect(screen.getByRole('img', { name: 'VFC: Estable' })).toBeTruthy();
});

it('muestra el SpO₂ de la noche aunque no haya FC ni VFC', async () => {
  await put({ resting_hr: null, hrv_ms: null, spo2_pct: 96.4, sleep_stages: null });
  render(<Sueno />);
  expect(await screen.findByText('Oxígeno en sangre (SpO₂)')).toBeTruthy();
  expect(screen.getByText('96.4')).toBeTruthy();
});

it('sin línea base suficiente no muestra medidor de FC', async () => {
  await put({ resting_hr: 60, sleep_stages: null });
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText('FC en reposo')).toBeTruthy());
  expect(screen.queryByRole('img', { name: /FC en reposo:/ })).toBeNull();
});

it('compara con el promedio de noches previas', async () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
  for (const n of [6, 7, 8]) {
    await put({
      id: day(n),
      local_date: day(n),
      bed_time: '23:00',
      sleep_h: 8,
      sleep_stages: JSON.stringify([
        ['awake', '2026-12-01T00:00:00Z', '2026-12-01T00:24:00Z'],
        ['light', '2026-12-01T00:24:00Z', '2026-12-01T03:12:00Z'],
        ['rem', '2026-12-01T03:12:00Z', '2026-12-01T04:48:00Z'],
        ['deep', '2026-12-01T04:48:00Z', '2026-12-01T06:24:00Z'],
        ['light', '2026-12-01T06:24:00Z', '2026-12-01T08:00:00Z'],
      ]),
    });
  }
  await put({ id: day(9), local_date: day(9) });
  window.history.replaceState({}, '', '/sueno?date=2026-12-09');
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText(/vs tu promedio/)).toBeTruthy());
});

it('sin fases: duración y aviso', async () => {
  await put({ sleep_stages: null });
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText(/no envió las fases/)).toBeTruthy());
  expect(screen.queryByRole('img', { name: /Hipnograma/ })).toBeNull();
});

it('sin noche registrada: estado vacío', async () => {
  render(<Sueno />);
  await waitFor(() => expect(screen.getByText('Sin datos de sueño')).toBeTruthy());
});

it('calendario semanal: 7 días, enlaces a otras noches, puntuación y días futuros sin enlace', async () => {
  const st = JSON.stringify([
    ['awake', '2026-12-01T00:00:00Z', '2026-12-01T00:24:00Z'],
    ['light', '2026-12-01T00:24:00Z', '2026-12-01T03:12:00Z'],
    ['rem', '2026-12-01T03:12:00Z', '2026-12-01T04:48:00Z'],
    ['deep', '2026-12-01T04:48:00Z', '2026-12-01T06:24:00Z'],
    ['light', '2026-12-01T06:24:00Z', '2026-12-01T08:00:00Z'],
  ]);
  await put({ id: '2026-12-08', local_date: '2026-12-08', sleep_h: 8, bed_time: '23:00', sleep_stages: st });
  await put({ id: '2026-12-10', local_date: '2026-12-10', sleep_h: 7.2, bed_time: '23:00', sleep_stages: null });
  window.history.replaceState({}, '', '/sueno?date=2026-12-08');
  render(<Sueno />);
  const week = await screen.findByRole('region', { name: 'Calendario de la semana' });
  const cells = week.querySelectorAll('li');
  expect(cells).toHaveLength(7);
  await waitFor(() => expect(week.querySelector('a[href="/sueno?date=2026-12-08"]')!.textContent).toContain('8:00'));
  const mar = week.querySelector('a[href="/sueno?date=2026-12-08"]')!;
  expect(mar.getAttribute('aria-current')).toBe('date');
  expect(mar.textContent).toContain('8:00');
  expect(mar.getAttribute('aria-label')).toMatch(/puntuación \d+/);
  const jue = week.querySelector('a[href="/sueno?date=2026-12-10"]')!;
  expect(jue.textContent).toContain('7:12');
  expect(jue.getAttribute('aria-label')).not.toMatch(/puntuación/);
});

describe('tendencias', () => {
  const st = JSON.stringify([
    ['awake', '2026-12-01T00:00:00Z', '2026-12-01T00:24:00Z'],
    ['light', '2026-12-01T00:24:00Z', '2026-12-01T03:12:00Z'],
    ['rem', '2026-12-01T03:12:00Z', '2026-12-01T04:48:00Z'],
    ['deep', '2026-12-01T04:48:00Z', '2026-12-01T06:24:00Z'],
    ['light', '2026-12-01T06:24:00Z', '2026-12-01T08:00:00Z'],
  ]);
  const night = (date: string, h: number, over: Record<string, unknown> = {}) =>
    put({ id: date, local_date: date, sleep_h: h, bed_time: '23:00', wake_time: '07:00', sleep_stages: st, ...over });

  it('pestañas Día/Semana/Mes/Año con la activa marcada', async () => {
    window.history.replaceState({}, '', '/sueno?view=mes&date=2026-12-09');
    render(<Sueno />);
    const tabs = screen.getByRole('navigation', { name: 'Vista' });
    expect(tabs.querySelectorAll('a')).toHaveLength(4);
    expect(tabs.querySelector('[aria-current="page"]')!.textContent).toBe('Mes');
    expect(tabs.querySelector('a[href="/sueno?view=semana&date=2026-12-09"]')).toBeTruthy();
    expect(tabs.querySelector('a[href="/sueno?date=2026-12-09"]')!.textContent).toBe('Día');
  });

  it('semana: resumen, gráficas y fases promedio', async () => {
    await night('2026-12-07', 8);
    await night('2026-12-08', 7);
    window.history.replaceState({}, '', '/sueno?view=semana&date=2026-12-09');
    render(<Sueno />);
    await waitFor(() => expect(screen.getByText('2 noches registradas en el periodo.')).toBeTruthy());
    expect(screen.getByText('7 h 30 min')).toBeTruthy(); // promedio
    expect(screen.getByText('23:00')).toBeTruthy();
    expect(screen.getByRole('img', { name: /^Duración: 2026-12-07 8 h/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: /^Puntuación: / })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Fases promedio' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Periodo anterior' }).getAttribute('href')).toBe(
      '/sueno?view=semana&date=2026-12-02',
    );
  });

  it('mes sin noches: estado vacío; sin enlace a periodos futuros', async () => {
    const d = todayLocal();
    window.history.replaceState({}, '', `/sueno?view=ano&date=${d}`);
    render(<Sueno />);
    await waitFor(() => expect(screen.getByText('Sin noches en este periodo')).toBeTruthy());
    expect(screen.queryByRole('link', { name: 'Periodo siguiente' })).toBeNull();
  });

  it('FC en reposo y VFC: promedios y líneas de tendencia', async () => {
    await night('2026-12-07', 8, { resting_hr: 60, hrv_ms: 40 });
    await night('2026-12-08', 7, { resting_hr: 64, hrv_ms: 45 });
    window.history.replaceState({}, '', '/sueno?view=semana&date=2026-12-09');
    render(<Sueno />);
    await waitFor(() => expect(screen.getByText('FC en reposo promedio')).toBeTruthy());
    expect(screen.getByText('VFC promedio')).toBeTruthy();
    expect(
      screen.getByRole('img', { name: /^FC en reposo \(lpm\): 2026-12-07 60 lpm, 2026-12-08 64 lpm$/ }),
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: /^VFC \(ms\): 2026-12-07 40 ms/ })).toBeTruthy();
  });

  it('semana con solo vitales (sin sueño): muestra FC y no el estado vacío ni gráficas de sueño', async () => {
    await put({
      id: '2026-12-08',
      local_date: '2026-12-08',
      sleep_h: null,
      bed_time: null,
      wake_time: null,
      sleep_stages: null,
      resting_hr: 58,
      hrv_ms: null,
    });
    window.history.replaceState({}, '', '/sueno?view=semana&date=2026-12-09');
    render(<Sueno />);
    await waitFor(() => expect(screen.getByText('FC en reposo promedio')).toBeTruthy());
    expect(screen.queryByText('Sin noches en este periodo')).toBeNull();
    expect(screen.queryByRole('img', { name: /^Duración:/ })).toBeNull();
    expect(screen.queryByText('VFC promedio')).toBeNull();
  });

  it('hasNext permite volver a la semana actual aunque date + 7 días caiga en el futuro', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T18:00:00Z')); // miércoles
    // Sábado de la semana anterior: shiftPeriod(+1) = 2026-12-12 (> today), pero el inicio de esa semana es 2026-12-07 (<= today)
    window.history.replaceState({}, '', '/sueno?view=semana&date=2026-12-05');
    render(<Sueno />);
    await waitFor(() => expect(screen.getByText('Sin noches en este periodo')).toBeTruthy());
    const next = screen.getByRole('link', { name: 'Periodo siguiente' });
    expect(next.getAttribute('href')).toBe('/sueno?view=semana&date=2026-12-12');
  });
});

it('lleva a los sonidos para dormir, también sin datos y en una noche pasada', async () => {
  window.history.replaceState({}, '', '/sueno?date=2026-12-02');
  render(<Sueno />);
  const link = await screen.findByRole('link', { name: /Sonidos para dormir/ });
  expect(link.getAttribute('href')).toBe('/sonidos-dormir?desde=sueno&date=2026-12-02');
});
