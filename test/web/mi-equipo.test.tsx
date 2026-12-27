import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', async (orig) => ({ ...(await orig<any>()), apiJson: (...a: any[]) => apiJson(...a) }));
const syncNow = vi.fn(async () => ({ sent: 0, received: 0 }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: () => syncNow() }));

import { defaultTrainingProfile, type TrainingProfile } from '../../src/shared/training-profile';
import { localDb } from '../../src/web/db/local';
import { MiEquipo } from '../../src/web/screens/MiEquipo';
import { seededCatalog } from '../helpers/catalog';
import { setUnits } from '../../src/web/units';

const none = { fixed: [], adjustable: null };
const detail = { bench: 'no', extras: [], dumbbells: none, kettlebells: none };
const base = defaultTrainingProfile();
const profile = (casa: string[] = [], casa_detalle?: object): TrainingProfile =>
  ({
    ...base,
    activities: ['casa'],
    onboarding_state: 'done',
    updated_at: '2026-12-01T00:00:00Z',
    equipment: { ...base.equipment, casa, ...(casa_detalle ? { casa_detalle } : {}) },
  }) as TrainingProfile;
const puts = () =>
  apiJson.mock.calls.filter(([, o]) => o?.method === 'PUT').map(([url, o]) => [url, JSON.parse(o.body)]);
const serve = (p: TrainingProfile) =>
  apiJson.mockImplementation(async (_url: string, o?: { method?: string; body?: string }) =>
    o?.method === 'PUT' ? { ...p, equipment: { ...p.equipment, ...JSON.parse(o.body!) } } : p,
  );
const chip = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
const add = (kg: string, two = true) => {
  type('Peso de cada mancuerna (kg)', kg);
  fireEvent.change(screen.getByLabelText('Cuántas mancuernas'), { target: { value: two ? '2' : '1' } });
  click('Agregar peso de mancuerna');
};
const open = async (p: TrainingProfile) => {
  serve(p);
  render(<MiEquipo />);
  await screen.findByRole('heading', { name: 'Mi equipo' });
  await screen.findByRole('button', { name: 'Guardar equipo' });
};

beforeEach(async () => {
  localStorage.clear();
  apiJson.mockReset();
  setUnits('metric');
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
afterEach(cleanup);

it('captura pesos, sin banco, y los guarda', async () => {
  await open(profile());
  fireEvent.click(chip('Tengo mancuernas'));
  add('5');
  add('12', false);
  expect(screen.getByText('5 kg ×2')).toBeTruthy();
  expect(screen.getByText('12 kg ×1')).toBeTruthy();
  click('Guardar equipo');
  expect(await screen.findByText('Equipo guardado.')).toBeTruthy();
  expect(puts()).toEqual([
    [
      '/api/training-profile/home-gear',
      {
        casa: ['mancuernas'],
        casa_detalle: {
          ...detail,
          dumbbells: {
            fixed: [
              { kg: 5, count: 2 },
              { kg: 12, count: 1 },
            ],
            adjustable: null,
          },
        },
      },
    ],
  ]);
});

it('en libras guarda kilos y muestra el número de la mancuerna', async () => {
  setUnits('imperial');
  await open(profile(['mancuernas']));
  type('Peso de cada mancuerna (lb)', '20');
  click('Agregar peso de mancuerna');
  expect(screen.getByText('20 lb ×2')).toBeTruthy();
  click('Guardar equipo');
  await screen.findByText('Equipo guardado.');
  expect(puts()[0]![1].casa_detalle.dumbbells.fixed).toEqual([{ kg: 9.07, count: 2 }]);
});

it('un peso repetido o fuera de rango se explica junto al campo y no se agrega', async () => {
  await open(profile(['mancuernas']));
  add('5');
  add('5');
  expect(screen.getByRole('alert').textContent).toBe('Ya agregaste ese peso.');
  add('200');
  expect(screen.getByRole('alert').textContent).toBe('Escribe un peso entre 0.5 y 100 kg.');
  expect(screen.getAllByText(/ ×2$/)).toHaveLength(1);
});

it('un peso escrito sin tocar «Agregar» también se guarda', async () => {
  await open(profile(['mancuernas']));
  type('Peso de cada mancuerna (kg)', '8');
  click('Guardar equipo');
  await screen.findByText('Equipo guardado.');
  expect(puts()[0]![1].casa_detalle.dumbbells.fixed).toEqual([{ kg: 8, count: 2 }]);
});

it('fijas y ajustables a la vez; ajustables al revés no se guardan', async () => {
  await open(profile(['mancuernas']));
  add('5');
  fireEvent.click(chip('También tengo mancuernas ajustables'));
  type('Mínimo (kg)', '24');
  type('Máximo (kg)', '2');
  type('Sube de (kg)', '2');
  click('Guardar equipo');
  expect((await screen.findByRole('alert')).textContent).toBe(
    'En las ajustables, el mínimo debe ser menor que el máximo.',
  );
  expect(puts()).toEqual([]);
  type('Mínimo (kg)', '2');
  type('Máximo (kg)', '24');
  click('Guardar equipo');
  await screen.findByText('Equipo guardado.');
  expect(puts()[0]![1].casa_detalle.dumbbells).toEqual({
    fixed: [{ kg: 5, count: 2 }],
    adjustable: { min_kg: 2, max_kg: 24, step_kg: 2, count: 2 },
  });
});

it('el anclaje solo sale con ligas; cada pelota se marca aparte', async () => {
  await open(profile());
  expect(screen.queryByRole('checkbox', { name: 'Anclaje para puerta' })).toBeNull();
  fireEvent.click(chip('Ligas'));
  fireEvent.click(chip('Anclaje para puerta'));
  fireEvent.click(chip('Balón medicinal'));
  fireEvent.click(screen.getByRole('radio', { name: 'Inclinable' }));
  click('Guardar equipo');
  await screen.findByText('Equipo guardado.');
  expect(puts()[0]![1]).toEqual({
    casa: ['ligas', 'pelota'],
    casa_detalle: { ...detail, bench: 'inclinable', extras: ['anclaje', 'balon'] },
  });
});

it('si falla al guardar, lo capturado sigue y se puede reintentar', async () => {
  await open(profile(['mancuernas']));
  add('5');
  apiJson.mockRejectedValueOnce(new TypeError('offline'));
  click('Guardar equipo');
  expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo guardar/);
  expect(screen.getByText('5 kg ×2')).toBeTruthy();
  click('Guardar equipo');
  expect(await screen.findByText('Equipo guardado.')).toBeTruthy();
});

it('abre con lo guardado y deja quitar un peso', async () => {
  await open(
    profile(['mancuernas', 'tapete'], {
      ...detail,
      bench: 'plano',
      dumbbells: { fixed: [{ kg: 5, count: 2 }], adjustable: null },
    }),
  );
  expect((screen.getByRole('radio', { name: 'Plano' }) as HTMLInputElement).checked).toBe(true);
  expect(chip('Tapete').checked).toBe(true);
  click('Quitar 5 kg');
  await waitFor(() => expect(screen.queryByText('5 kg ×2')).toBeNull());
});

it('sin conexión ni copia guardada lo dice', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<MiEquipo />);
  expect(await screen.findByText('Conéctate a internet para ver y editar tu equipo.')).toBeTruthy();
  expect(within(document.body).queryByRole('button', { name: 'Guardar equipo' })).toBeNull();
});

/* ── Compras ── */
const seedBody = async () => {
  await localDb.exercises.bulkPut(seededCatalog() as never);
  await localDb.table('body_metric').put({ id: 'b', local_date: '2026-01-01', weight_kg: 80 });
};
const advice = () => screen.findByRole('region', { name: 'Qué te conviene comprar' });

it('sin historial dice que son estimados y que unas ajustables cubrirían los tres', async () => {
  await seedBody();
  await open(profile(['mancuernas'], detail));
  const box = await advice();
  expect(within(box).getAllByText(/^Par de /)).toHaveLength(3);
  expect(within(box).getAllByText(/estimado/).length).toBeGreaterThan(0);
  expect(within(box).getByText('Unas ajustables cubrirían los tres.')).toBeTruthy();
});

it('«Ya lo tengo» lo guarda en el inventario sin perder lo que se estaba escribiendo', async () => {
  await seedBody();
  await open(profile(['mancuernas'], detail));
  add('50');
  const box = await advice();
  const item = within(box).getAllByRole('listitem')[0]!;
  const kg = Number(item.textContent!.match(/Par de ([\d.]+) kg/)![1]);
  fireEvent.click(within(item).getByRole('button', { name: /^Ya lo tengo/ }));
  await waitFor(() => expect(puts()).toHaveLength(1));
  expect(puts()[0]![1].casa_detalle.dumbbells.fixed).toEqual([{ kg, count: 2 }]);
  expect(await screen.findByText(`${kg} kg ×2`)).toBeTruthy();
  expect(screen.getByText('50 kg ×2')).toBeTruthy();
});

it('«No me interesa» lo oculta 90 días', async () => {
  await seedBody();
  await open(profile(['mancuernas'], detail));
  const first = within(await advice()).getAllByRole('listitem')[0]!;
  const title = within(first).getByText(/^Par de /).textContent!;
  fireEvent.click(within(first).getByRole('button', { name: /^No me interesa/ }));
  await waitFor(() => expect(screen.queryByText(title)).toBeNull());
  cleanup();
  await open(profile(['mancuernas'], detail));
  await advice();
  expect(screen.queryByText(title)).toBeNull();
  cleanup();
  const saved = JSON.parse(localStorage.getItem('brazada.gear_hidden')!) as Record<string, number>;
  const old = Object.fromEntries(Object.entries(saved).map(([k, at]) => [k, at - 91 * 86_400_000]));
  localStorage.setItem('brazada.gear_hidden', JSON.stringify(old));
  await open(profile(['mancuernas'], detail));
  expect(await screen.findByText(title)).toBeTruthy();
});

it('en un teléfono recién abierto sincroniza y luego recomienda', async () => {
  syncNow.mockImplementationOnce(async () => {
    await seedBody();
    return { sent: 0, received: 1 };
  });
  await open(profile(['mancuernas'], detail));
  expect((await within(await advice()).findAllByText(/^Par de /)).length).toBeGreaterThan(0);
});

it('desmarcar mancuernas no borra sus pesos', async () => {
  const dumbbells = { fixed: [{ kg: 5, count: 2 }], adjustable: null };
  await open(profile(['mancuernas'], { ...detail, dumbbells }));
  fireEvent.click(chip('Tengo mancuernas'));
  click('Guardar equipo');
  await screen.findByText('Equipo guardado.');
  expect(puts()[0]![1]).toMatchObject({ casa: [], casa_detalle: { dumbbells } });
});

it('«Ya lo tengo» no da por guardado lo demás que se estaba editando', async () => {
  await seedBody();
  await open(profile(['mancuernas'], detail));
  fireEvent.click(chip('Ligas'));
  const item = within(await advice()).getAllByRole('listitem')[0]!;
  fireEvent.click(within(item).getByRole('button', { name: /^Ya lo tengo/ }));
  expect(await screen.findByText('Se agregó a tu equipo. Aún faltan por guardar tus otros cambios.')).toBeTruthy();
  expect(screen.queryByText('Equipo guardado.')).toBeNull();
  click('Guardar equipo');
  expect(await screen.findByText('Equipo guardado.')).toBeTruthy();
});
