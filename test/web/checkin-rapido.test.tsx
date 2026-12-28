import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async (_table: string, _row: Record<string, unknown>) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));

import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';
import { CheckIn } from '../../src/web/screens/CheckIn';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import { buildRationaleEs } from '../../src/shared/workout-templates';

beforeEach(async () => {
  save.mockClear();
  await localDb.table('wellness').clear();
});
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('tres toques guardan el check-in en escala Hooper y terminan solos', async () => {
  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Baja');
  expect(save).not.toHaveBeenCalled();
  tap('¿Algún dolor o molestia? No');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(
    'wellness',
    expect.objectContaining({
      sleep_quality: 2,
      fatigue: 6,
      stress: 4,
      soreness: 2,
      pain_regions: null,
      source: 'manual',
      local_date: expect.any(String),
    }),
  );
});

it('responder de nuevo cambia la respuesta antes del tercer toque y con dolor despliega zonas sin guardar aún', async () => {
  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Mal');
  tap('¿Cómo dormiste? Regular');
  tap('¿Y tu energía? Alta');
  tap('¿Algún dolor o molestia? Sí');
  expect(save).not.toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Hombro der.' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'General' })).toBeTruthy();
  tap('Guardar');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'wellness',
    expect.objectContaining({
      sleep_quality: 4,
      fatigue: 2,
      soreness: 4,
      pain_regions: null,
    }),
  );
});

it('flujo con dolor permite elegir múltiples zonas + intensidad Fuerte y genera pain_regions válido para readiness.ts', async () => {
  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Normal');
  tap('¿Algún dolor o molestia? Sí');
  expect(save).not.toHaveBeenCalled();

  tap('Hombro der.');
  tap('Espalda baja');
  tap('Fuerte');
  tap('Guardar');

  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledTimes(1);
  const savedPayload = save.mock.calls[0][1] as Record<string, unknown>;
  expect(savedPayload).toEqual(
    expect.objectContaining({
      sleep_quality: 2,
      fatigue: 4,
      stress: 4,
      soreness: 6,
      source: 'manual',
    }),
  );
  const parsed = JSON.parse(savedPayload.pain_regions as string);
  expect(parsed).toEqual([
    { region: 'hombro_der', level: 7 },
    { region: 'espalda_baja', level: 7 },
  ]);

  const { readiness, constraints } = deriveReadinessAndConstraints({
    date: savedPayload.local_date as string,
    wellness: {
      sleep_quality: savedPayload.sleep_quality as number,
      fatigue: savedPayload.fatigue as number,
      stress: savedPayload.stress as number,
      soreness: savedPayload.soreness as number,
      pain_regions: savedPayload.pain_regions as string,
    },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(constraints.codes).toEqual(
    expect.arrayContaining(['sin_paletas', 'sin_mariposa', 'pull_limitado', 'sin_empuje_hombro', 'sin_carga_axial']),
  );
  expect(constraints.codes).toContain('dolor_fuerte');
  // Marcó una zona, no cansancio: el motivo no debe decir otra cosa.
  expect(buildRationaleEs(readiness, constraints, 'rest')).not.toMatch(/cansancio/);
});

it('flujo con dolor Leve en Hombro der. activa protección suave y preserva sueño/fases de Health Connect', async () => {
  const today = todayLocal();
  const stages = JSON.stringify([['deep', `${today}T06:00:00Z`, `${today}T07:30:00Z`]]);
  await localDb.table('wellness').put({
    id: today,
    local_date: today,
    sleep_h: 7.5,
    bed_time: '23:00',
    wake_time: '06:30',
    resting_hr: 52.4,
    hrv_ms: 61,
    deep_min: 92.6,
    rem_min: 101.2,
    light_min: 225.4,
    awake_min: 15.8,
    awakenings: 2,
    sleep_stages: stages,
    source: 'health_connect',
    updated_at: `${today}T12:00:00.000Z`,
  });

  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Alta');
  tap('¿Algún dolor o molestia? Sí');
  tap('Hombro der.');
  tap('Leve');
  tap('Guardar');

  await waitFor(() => expect(onDone).toHaveBeenCalled());
  const savedPayload = save.mock.calls[0][1] as Record<string, unknown>;
  expect(savedPayload).toEqual(
    expect.objectContaining({
      local_date: today,
      sleep_quality: 2,
      fatigue: 2,
      stress: 4,
      soreness: 4,
      sleep_h: 7.5,
      bed_time: '23:00',
      wake_time: '06:30',
      resting_hr: 52,
      hrv_ms: 61,
      deep_min: 93,
      rem_min: 101,
      light_min: 225,
      awake_min: 16,
      awakenings: 2,
      sleep_stages: stages,
      pain_regions: JSON.stringify([{ region: 'hombro_der', level: 3 }]),
    }),
  );

  const { constraints } = deriveReadinessAndConstraints({
    date: today,
    wellness: {
      sleep_quality: 2,
      fatigue: 2,
      stress: 4,
      soreness: 4,
      pain_regions: savedPayload.pain_regions as string,
    },
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(constraints.codes).toContain('sin_paletas');
  expect(constraints.volume_factor).toBe(0.9);
});

it('save() de la base local fusiona la fila: mandar null no borra VFC, FC en reposo ni sueño ya guardados', async () => {
  const { save: realSave } = await vi.importActual<typeof import('../../src/web/db/local')>('../../src/web/db/local');
  const today = todayLocal();
  await localDb.table('wellness').put({
    id: today,
    local_date: today,
    sleep_h: 7.1,
    resting_hr: 55,
    hrv_ms: 62.5,
    deep_min: 90,
    source: 'health_connect',
    updated_at: `${today}T08:00:00.000Z`,
  });
  // Pantalla que solo conoce el ánimo (MoodPicker de una versión anterior o un cliente viejo).
  await realSave('wellness', {
    local_date: today,
    mood: 4,
    sleep_h: null,
    resting_hr: null,
    hrv_ms: null,
    deep_min: null,
  });
  const row = await localDb.table('wellness').get(today);
  expect(row).toMatchObject({ sleep_h: 7.1, resting_hr: 55, hrv_ms: 62.5, deep_min: 90, mood: 4 });
  const outbox = await localDb.outbox.where('id').equals(today).toArray();
  expect(outbox.at(-1)!.data).toMatchObject({ sleep_h: 7.1, resting_hr: 55, hrv_ms: 62.5, deep_min: 90, mood: 4 });
});

it('"Más detalle" abre el formulario completo con captura, dolor y peso', () => {
  render(<CheckIn />);
  expect(screen.queryByLabelText('Peso (kg, opcional)')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Más detalle/ }));
  expect(screen.getByLabelText('Peso (kg, opcional)')).toBeTruthy();
  expect(screen.getByLabelText('Subir captura de Health Connect (opcional)')).toBeTruthy();
});

it('check-in rápido preserva sueño, vitales y fases de Health Connect ya guardados en localDb', async () => {
  const today = todayLocal();
  const stages = JSON.stringify([['deep', `${today}T06:00:00Z`, `${today}T07:30:00Z`]]);
  await localDb.table('wellness').put({
    id: today,
    local_date: today,
    sleep_h: 7.4,
    bed_time: '23:15',
    wake_time: '06:39',
    resting_hr: 51,
    hrv_ms: 63.5,
    deep_min: 90.4,
    rem_min: 104.6,
    light_min: 230.2,
    awake_min: 18.7,
    awakenings: 2,
    sleep_stages: stages,
    source: 'health_connect',
    updated_at: `${today}T12:00:00.000Z`,
  });

  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Normal');
  tap('¿Algún dolor o molestia? No');

  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'wellness',
    expect.objectContaining({
      local_date: today,
      sleep_quality: 2,
      fatigue: 4,
      stress: 4,
      soreness: 2,
      sleep_h: 7.4,
      bed_time: '23:15',
      wake_time: '06:39',
      resting_hr: 51,
      hrv_ms: 63.5,
      deep_min: 90,
      rem_min: 105,
      light_min: 230,
      awake_min: 19,
      awakenings: 2,
      sleep_stages: stages,
    }),
  );
});

it('CheckIn detallado precarga sueño y vitales existentes y preserva fases al guardar sin editarlas', async () => {
  const today = todayLocal();
  const stages = JSON.stringify([['rem', `${today}T08:00:00Z`, `${today}T09:00:00Z`]]);
  await localDb.table('wellness').put({
    id: today,
    local_date: today,
    sleep_h: 7.2,
    bed_time: '23:10',
    wake_time: '06:30',
    resting_hr: 53,
    hrv_ms: 58,
    deep_min: 80,
    rem_min: 100,
    light_min: 240,
    awake_min: 12,
    awakenings: 1,
    sleep_stages: stages,
    source: 'health_connect',
    updated_at: `${today}T12:00:00.000Z`,
  });

  const onDone = vi.fn();
  render(<CheckIn detailed onDone={onDone} />);

  await waitFor(() => {
    expect((screen.getByLabelText('Me dormí a las') as HTMLInputElement).value).toBe('23:10');
    expect((screen.getByLabelText('Desperté a las') as HTMLInputElement).value).toBe('06:30');
    expect((screen.getByLabelText('Horas que marca mi reloj (opcional)') as HTMLInputElement).value).toBe('7.2');
    expect((screen.getByLabelText('FC en reposo (lpm)') as HTMLInputElement).value).toBe('53');
    expect((screen.getByLabelText('VFC / HRV (ms)') as HTMLInputElement).value).toBe('58');
  });

  fireEvent.click(screen.getByLabelText('Fatiga: 3'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));

  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'wellness',
    expect.objectContaining({
      local_date: today,
      fatigue: 3,
      sleep_h: 7.2,
      bed_time: '23:10',
      wake_time: '06:30',
      resting_hr: 53,
      hrv_ms: 58,
      deep_min: 80,
      rem_min: 100,
      light_min: 240,
      awake_min: 12,
      awakenings: 1,
      sleep_stages: stages,
    }),
  );
});

it('CheckIn detallado permite sobrescribir horas de sueño manteniendo vitales y fases existentes', async () => {
  const today = todayLocal();
  await localDb.table('wellness').put({
    id: today,
    local_date: today,
    sleep_h: 7.0,
    bed_time: '23:00',
    wake_time: '06:00',
    resting_hr: 50,
    hrv_ms: 60,
    deep_min: 85,
    rem_min: 95,
    light_min: 220,
    awake_min: 20,
    awakenings: 1,
    sleep_stages: '[["deep","a","b"]]',
    source: 'health_connect',
    updated_at: `${today}T12:00:00.000Z`,
  });

  const onDone = vi.fn();
  render(<CheckIn detailed onDone={onDone} />);

  await waitFor(() =>
    expect((screen.getByLabelText('Horas que marca mi reloj (opcional)') as HTMLInputElement).value).toBe('7'),
  );
  fireEvent.input(screen.getByLabelText('Horas que marca mi reloj (opcional)'), { target: { value: '7.8' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar check-in' }));

  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'wellness',
    expect.objectContaining({
      sleep_h: 7.8,
      bed_time: '23:00',
      wake_time: '06:00',
      resting_hr: 50,
      hrv_ms: 60,
      deep_min: 85,
      rem_min: 95,
      light_min: 220,
      awake_min: 20,
      awakenings: 1,
      sleep_stages: '[["deep","a","b"]]',
    }),
  );
});

it('el dolor se guarda del lado elegido y el resumen del check-in queda para Hoy', async () => {
  const { takeCheckinResult } = await import('../../src/web/checkin-result');
  takeCheckinResult();
  render(<CheckIn onDone={vi.fn()} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Normal');
  tap('¿Algún dolor o molestia? Sí');
  expect(screen.getByRole('button', { name: 'Hombro izq.' })).toBeTruthy();
  tap('Hombro izq.');
  tap('Guardar');
  await waitFor(() => expect(takeCheckinResult()).toMatch(/hombro izq\./));
});

it('el ánimo elegido se guarda con el check-in y sin elegirlo no se toca', async () => {
  const answer = () => {
    fireEvent.click(screen.getByRole('button', { name: '¿Cómo dormiste? Bien' }));
    fireEvent.click(screen.getByRole('button', { name: '¿Y tu energía? Alta' }));
    fireEvent.click(screen.getByRole('button', { name: '¿Algún dolor o molestia? No' }));
  };
  save.mockClear();
  const first = render(<CheckIn onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '¿Cómo te sientes? Bien' }));
  answer();
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('wellness', expect.objectContaining({ mood: 4, sleep_quality: 2 })),
  );
  first.unmount();
  save.mockClear();
  render(<CheckIn onDone={vi.fn()} />);
  answer();
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect((save.mock.calls as any[])[0][1]).not.toHaveProperty('mood');
});

it('mapa anatómico Frente/Espalda sincroniza con las zonas y guarda correctamente', async () => {
  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Normal');
  tap('¿Algún dolor o molestia? Sí');

  // En vista Frente, seleccionar Hombro der. desde el mapa SVG
  fireEvent.click(screen.getByRole('checkbox', { name: 'Mapa: Hombro der.' }));
  expect(screen.getByRole('button', { name: 'Hombro der.' }).getAttribute('aria-pressed')).toBe('true');

  // Cambiar a vista Espalda y seleccionar Espalda baja desde el mapa SVG
  fireEvent.click(screen.getByRole('tab', { name: /Espalda/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Mapa: Espalda baja' }));
  expect(screen.getByRole('button', { name: 'Espalda baja' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(/Hombro der\. y Espalda baja/)).toBeTruthy();

  tap('Guardar');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  const savedPayload = save.mock.calls[0][1] as Record<string, unknown>;
  expect(JSON.parse(savedPayload.pain_regions as string)).toEqual([
    { region: 'hombro_der', level: 3 },
    { region: 'espalda_baja', level: 3 },
  ]);
});

it('el halo de Tali responde al ánimo seleccionado', () => {
  const { container } = render(<CheckIn onDone={vi.fn()} />);
  expect(container.querySelector('.checkin-halo')?.getAttribute('data-mood')).toBe('0');
  fireEvent.click(screen.getByRole('button', { name: '¿Cómo te sientes? Bien' }));
  expect(container.querySelector('.checkin-halo')?.getAttribute('data-mood')).toBe('4');
  fireEvent.click(screen.getByRole('button', { name: '¿Cómo te sientes? Muy bien' }));
  expect(container.querySelector('.checkin-halo')?.getAttribute('data-mood')).toBe('5');
});

it('«Medio» cuida la zona sin mandar a descansar, y se puede marcar muñeca, codo y cadera', async () => {
  const onDone = vi.fn();
  render(<CheckIn onDone={onDone} />);
  tap('¿Cómo dormiste? Bien');
  tap('¿Y tu energía? Normal');
  tap('¿Algún dolor o molestia? Sí');
  for (const z of ['Muñeca izq.', 'Codo der.', 'Cadera izq.']) tap(z);
  tap('Medio');
  tap('Guardar');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  const row = save.mock.calls[0][1] as Record<string, any>;
  expect(JSON.parse(row.pain_regions)).toEqual([
    { region: 'codo_der', level: 5 },
    { region: 'muneca_izq', level: 5 },
    { region: 'cadera_izq', level: 5 },
  ]);
  const { constraints } = deriveReadinessAndConstraints({
    date: row.local_date,
    wellness: row,
    workouts28d: [],
    yesterdayGymMuscles: [],
  });
  expect(constraints.codes).toEqual(expect.arrayContaining(['cuidar_codo', 'cuidar_muneca', 'cuidar_cadera']));
  expect(constraints.codes).not.toContain('dolor_fuerte');
  expect(constraints.codes).not.toContain('cansancio');
});
