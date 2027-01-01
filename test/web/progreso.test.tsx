import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { defaultTrainingProfile } from '../../src/shared/training-profile';
import { todayLocal } from '../../src/web/today';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));

import { Progreso } from '../../src/web/screens/Progreso';
import { localDb } from '../../src/web/db/local';

function data(over: Record<string, unknown> = {}) {
  const end = todayLocal();
  const days = Array.from({ length: 28 }, (_, i) => {
    const date = addDays(end, i - 27);
    const logged = i >= 24; // últimos 4 días
    return {
      date,
      kcal: logged ? 2000 : 0,
      protein_g: logged ? 120 : 0,
      meals: logged ? 2 : 0,
      workouts: i === 27 ? 1 : 0,
    };
  });
  return {
    end,
    days,
    targets: { kcal: 2400, protein_g: 144 },
    weights: [
      { date: addDays(end, -20), kg: 82 },
      { date: addDays(end, -10), kg: 81.4 },
      { date: end, kg: 80.6 },
    ],
    totals: { logged_days: 12, workouts: 3, swim_m: 400 },
    ...over,
  };
}

beforeEach(async () => {
  apiJson.mockReset();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('muestra racha, peso e insignias ganadas', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  expect(await screen.findByText('días seguidos')).toBeTruthy();
  expect(screen.getByLabelText('Racha').textContent).toMatch(/4/);
  expect(screen.getByText('80.6 kg')).toBeTruthy();
  expect(screen.getByText(/−1\.4 kg desde/)).toBeTruthy();
  expect(screen.getByLabelText('3 días seguidos: lograda')).toBeTruthy();
  expect(screen.getByLabelText(/Semana completa: Registra comidas 7 días seguidos/)).toBeTruthy();
  expect(screen.getByText(/\/7/)).toBeTruthy();
});

it('los accesos de Progreso son solo avances: semana, hallazgos, plan e historial', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  const nav = await screen.findByRole('navigation', { name: 'Explora tu progreso' });
  const hrefs = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'));
  expect(hrefs).toEqual(['/progreso/musculatura', '/revision', '/hallazgos', '/plan', '/historial']);
});

it('sin peso suficiente da una pista en vez de gráfica', async () => {
  apiJson.mockResolvedValue(data({ weights: [] }));
  render(<Progreso />);
  expect(await screen.findByText(/Registra tu peso un par de veces/)).toBeTruthy();
});

/** Simula teléfono sin señal (navigator.onLine) durante una prueba. */
const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true });

it('sin conexión usa lo último guardado', async () => {
  setOnline(false);
  await localDb.meta.put({ key: 'progress:last', value: data() });
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Progreso />);
  expect(await screen.findByText(/Sin conexión\. Mostrando lo último guardado/)).toBeTruthy();
  expect(screen.getByText('80.6 kg')).toBeTruthy();
  setOnline(true);
});

it('sin conexión y sin caché lo dice', async () => {
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Progreso />);
  expect(await screen.findByText('Sin conexión')).toBeTruthy();
});

it('muestra el nivel de Tali con XP, avance y lo que viene', async () => {
  apiJson.mockResolvedValue(data({ totals: { logged_days: 75, workouts: 0, swim_m: 0 } }));
  render(<Progreso />);
  const card = await screen.findByLabelText('Nivel 2 de 6: Brote');
  expect(card.textContent).toMatch(/150 XP/);
  expect(card.textContent).toMatch(/faltan 250 para Constante/);
  expect(card.textContent).toMatch(/En el siguiente nivel: banda deportiva/);
  // La Tali de la tarjeta lleva lo desbloqueado.
  await waitFor(() =>
    expect(screen.getByRole('region', { name: 'Tali' }).querySelector('[data-gear="goggles"]')).toBeTruthy(),
  );
});

it('nivel máximo: barra completa y sin siguiente nivel', async () => {
  apiJson.mockResolvedValue(data({ totals: { logged_days: 1500, workouts: 0, swim_m: 0 } }));
  render(<Progreso />);
  const card = await screen.findByLabelText('Nivel 6 de 6: Leyenda');
  expect(card.textContent).toMatch(/¡nivel máximo!/);
  expect((card.querySelector('progress') as HTMLProgressElement).value).toBe(100);
});

it('abre el vestidor desde la tarjeta Tali', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir vestidor' }));
  expect(screen.getByRole('dialog', { name: 'Vestidor de Tali' })).toBeTruthy();
});

it('métricas avanzadas: CSS, VO₂, zonas y VFC al abrirlas, sin modo detalle', async () => {
  apiJson.mockImplementation(async (url: string) => {
    if (url.startsWith('/api/benchmarks/css')) {
      return {
        latest: { id: 'b1', local_date: '2026-12-01', t400_s: 400, t200_s: 204, css_pace_100_s: 112 },
        history: [],
      };
    }
    return data();
  });
  await localDb.table('workout').put({
    id: 'w_adv',
    local_date: '2026-12-10',
    kind: 'swim',
    duration_min: 40,
    vo2max: 52.3,
    hr_zones: JSON.stringify([10, 20, 15, 5, 2]),
  });
  await localDb.table('wellness').put({ id: '2026-12-15', local_date: '2026-12-15', hrv_ms: 62, resting_hr: 54 });
  render(<Progreso />);
  await screen.findByText(/Métricas avanzadas/);
  fireEvent.click(screen.getByText(/Métricas avanzadas/));
  await waitFor(() => expect(document.querySelector('.adv-grid')?.textContent).toMatch(/1:52/));
  const grid = document.querySelector('.adv-grid')!.textContent!;
  expect(grid).toMatch(/52\.3/); // VO₂ máximo
  expect(grid).toMatch(/Aeróbica básica: 10 min/);
  expect(grid).toMatch(/VFC 62 ms/);
  expect(grid).toMatch(/FC en reposo 54 lpm/);
  expect(screen.getByRole('link', { name: /Hacer la prueba o ver tu evolución/ })).toBeTruthy();
});

it('métricas avanzadas sin red: el CSS sale de la caché local', async () => {
  await localDb.meta.put({ key: 'progress:last', value: data() });
  await localDb.meta.put({ key: 'benchmarks:css', value: { local_date: '2026-11-20', css_pace_100_s: 118 } });
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Progreso />);
  await screen.findByText(/Métricas avanzadas/);
  fireEvent.click(screen.getByText(/Métricas avanzadas/));
  await waitFor(() => expect(document.querySelector('.adv-grid')?.textContent).toMatch(/1:58/));
});

it('métricas avanzadas sin datos: mensajes honestos en cada métrica', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  await screen.findByText(/Métricas avanzadas/);
  fireEvent.click(screen.getByText(/Métricas avanzadas/));
  await waitFor(() => expect(document.querySelector('.adv-grid')).toBeTruthy());
  const grid = document.querySelector('.adv-grid')!.textContent!;
  expect(grid).toMatch(/Todavía no hiciste la prueba CSS/);
  expect(grid).toMatch(/aún no ha reportado VO₂ máximo/);
  expect(grid).toMatch(/No hay un entreno con zonas registradas/);
  expect(grid).toMatch(/Aún no hay VFC ni FC en reposo registradas/);
});

it('muestra tarjeta de estado del TDEE adaptativo (calibrado y en calibración)', async () => {
  apiJson.mockResolvedValue(
    data({
      tdee_status: {
        confidence: 'media',
        valid_weeks: 4,
        is_adaptive: true,
        tdee_kcal: 2540,
        week_logged_days: 5,
        week_weigh_ins: 2,
        min_logged_days: 5,
        min_weigh_ins: 2,
      },
    }),
  );
  const { unmount } = render(<Progreso />);
  const card = await screen.findByLabelText('Calibración de calorías');
  expect(card.textContent).toMatch(/Metas calibradas · confianza media/);
  expect(card.textContent).toMatch(/2540 kcal\/día/);
  unmount();

  apiJson.mockResolvedValue(
    data({
      tdee_status: {
        confidence: 'baja',
        valid_weeks: 0,
        is_adaptive: false,
        tdee_kcal: null,
        week_logged_days: 5,
        week_weigh_ins: 1,
        min_logged_days: 5,
        min_weigh_ins: 2,
      },
    }),
  );
  render(<Progreso />);
  const card2 = await screen.findByLabelText('Calibración de calorías');
  expect(card2.textContent).toMatch(/Te falta 1 pesaje esta semana para afinar tus kcal/);
});

it('registra el peso desde la tarjeta Peso y lo muestra al momento', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  fireEvent.input(await screen.findByLabelText('Peso de hoy (kg)'), { target: { value: '79.9' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar peso' }));
  expect(await screen.findByText('Peso guardado: 79.9 kg')).toBeTruthy();
  expect(screen.getByText('79.9 kg')).toBeTruthy();
  const rows = await localDb.table('body_metric').toArray();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ weight_kg: 79.9, local_date: todayLocal(), source: 'manual' });
});

it('una sola tarjeta Tali, después de los datos, con racha, nivel, vestidor e insignias', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  const card = await screen.findByRole('region', { name: 'Tali' });
  for (const el of [
    screen.getByLabelText('Racha'),
    screen.getByLabelText(/^Nivel 1 de 6/),
    screen.getByRole('button', { name: 'Abrir vestidor' }),
    screen.getByRole('heading', { name: /Insignias/ }),
  ])
    expect(card.contains(el)).toBe(true);
  const travesias = screen.getByRole('region', { name: 'Travesías' });
  expect(travesias.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('en modo suave la tarjeta Tali va sin racha, con nivel e insignias', async () => {
  localStorage.setItem('brazada.gentle_mode', '1');
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  await screen.findByRole('region', { name: 'Tali' });
  expect(screen.queryByLabelText('Racha')).toBeNull();
  expect(screen.getByLabelText(/^Nivel 1 de 6/)).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Insignias/ })).toBeTruthy();
  localStorage.removeItem('brazada.gentle_mode');
});

it('/progreso#racha lleva el foco a la tarjeta Tali al cargar', async () => {
  history.replaceState(null, '', '/progreso#racha');
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  const card = await screen.findByRole('region', { name: 'Tali' });
  await waitFor(() => expect(document.activeElement).toBe(card));
  history.replaceState(null, '', '/');
});

it('los avances van antes que los accesos', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  const week = await screen.findByRole('region', { name: 'Esta semana' });
  const nav = screen.getByRole('navigation', { name: 'Explora tu progreso' });
  expect(week.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('Travesías solo sale para quien nada', async () => {
  localStorage.clear();
  const none = data({ totals: { logged_days: 12, workouts: 3, swim_m: 0 } });
  apiJson.mockResolvedValue(none);
  const v = render(<Progreso />);
  await screen.findByText('días seguidos');
  expect(screen.queryByRole('region', { name: 'Travesías' })).toBeNull();
  v.unmount();
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({ ...defaultTrainingProfile(), activities: ['natacion'] }),
  );
  render(<Progreso />);
  await screen.findByText('días seguidos');
  expect(screen.getByRole('region', { name: 'Travesías' })).toBeTruthy();
  localStorage.clear();
});

it('el promedio de comida no cuenta el día en curso y lo dice', async () => {
  const d = data();
  d.days[27] = { ...d.days[27], kcal: 300 };
  apiJson.mockResolvedValue(d);
  const { container } = render(<Progreso />);
  await waitFor(() => expect(container.querySelector('.week-bars figcaption')).toBeTruthy());
  expect(container.querySelector('.week-bars figcaption')?.textContent).toMatch(/promedio sin hoy 2000 kcal/);
});

it('con datos guardados de ayer, ese día ya cuenta en el promedio', async () => {
  const d = data();
  d.days = d.days.map((x) => ({ ...x, date: addDays(x.date, -1) }));
  d.end = addDays(d.end, -1);
  d.days[27] = { ...d.days[27], kcal: 300 };
  apiJson.mockResolvedValue(d);
  const { container } = render(<Progreso />);
  await waitFor(() => expect(container.querySelector('.week-bars figcaption')).toBeTruthy());
  expect(container.querySelector('.week-bars figcaption')?.textContent).toMatch(/promedio 1575 kcal/);
});
