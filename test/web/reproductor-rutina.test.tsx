import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const sampleDraft = {
  date: '2026-12-10',
  suggestionId: 'sug_1',
  workout: {
    kind: 'gym',
    activity: 'casa',
    template_id: 'gym_casa_fuerza_core',
    title: 'Fuerza en casa',
    focus: 'casa',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [
      {
        exercise_id: 'fx_Dumbbell_Squat',
        name: 'Sentadilla con mancuernas',
        images: ['/ex/Dumbbell_Squat/0.jpg', '/ex/Dumbbell_Squat/1.jpg'],
        sets: 2,
        reps: 10,
        rir: 2,
        rest_s: 45,
        weight_kg: 10,
        progression_note: 'La vez pasada 3×9 → 10 reps',
      },
      {
        exercise_id: 'ex_plancha',
        name: 'Plancha',
        images: ['/ex/Plank/0.jpg', '/ex/Plank/1.jpg'],
        sets: 1,
        reps: 40,
        rir: 2,
        rest_s: 45,
      },
    ],
  },
};

beforeEach(async () => {
  localStorage.clear();
  save.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  window.history.replaceState(null, '', '/entreno/guiado');
});

afterEach(() => {
  vi.useRealTimers();
});

it('sin borrador muestra aviso y enlace a sugerencia de hoy', async () => {
  render(<ReproductorRutina />);
  expect(await screen.findByText(/No hay una rutina de ejercicios cargada/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ir a sugerencia de hoy' }).getAttribute('href')).toBe('/entreno/sugerido');
});

it('reproduce series, descanso con +15 s, plancha con cuenta regresiva y guarda workout + gym_sets', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  const onDone = vi.fn();
  render(<ReproductorRutina onDone={onDone} />);

  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();
  expect(screen.getByText('Serie 1 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Kg') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('RIR') as HTMLInputElement).value).toBe('');

  fireEvent.input(screen.getByLabelText('Reps'), { target: { value: '12' } });
  fireEvent.input(screen.getByLabelText('RIR'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));

  // Descanso entre series con vista previa y +15 s
  expect(await screen.findByText('Descanso')).toBeTruthy();
  expect(screen.getByText('0:45')).toBeTruthy();
  expect(screen.getByText('Sigue · Serie 2 de 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  expect(screen.getByText('1:00')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));

  // Serie 2 hereda reps=12 y kg=10, con RIR vacío
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('12');
  expect((screen.getByLabelText('Kg') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('RIR') as HTMLInputElement).value).toBe('');

  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));
  expect(await screen.findByText('Sigue · Serie 1 de 1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));

  // Plancha (isométrico por tiempo)
  expect(await screen.findByRole('heading', { level: 2, name: 'Plancha' })).toBeTruthy();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await act(async () => {
    vi.advanceTimersByTime(40_050);
  });
  vi.useRealTimers();

  expect(await screen.findByRole('heading', { level: 2, name: '¡Rutina terminada!' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Guardar entreno/ }));

  await waitFor(() => expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({
    kind: 'gym',
    activity: 'casa',
    local_date: '2026-12-10',
    rpe: 5,
    notes: 'Fuerza en casa',
  })));

  const setCalls = save.mock.calls.filter((c: any[]) => c[0] === 'gym_set').map((c: any[]) => c[1]);
  expect(setCalls).toEqual([
    expect.objectContaining({ ord: 1, exercise_id: 'fx_Dumbbell_Squat', reps: 12, weight_kg: 10, rir: 2 }),
    expect.objectContaining({ ord: 2, exercise_id: 'fx_Dumbbell_Squat', reps: 12, weight_kg: 10, rir: null }),
    expect.objectContaining({ ord: 3, exercise_id: 'ex_plancha', reps: 40, weight_kg: null, rir: null }),
  ]);

  expect(await localDb.meta.get('workout_draft')).toBeUndefined();
  expect(onDone).toHaveBeenCalled();
});

it('cicla el modo de sonido (Voz → Pitidos → Silencio) y lo guarda en localStorage', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina />);
  const btn = await screen.findByRole('button', { name: /Sonido: Voz/ });
  fireEvent.click(btn);
  expect(screen.getByRole('button', { name: /Sonido: Pitidos/ })).toBeTruthy();
  expect(localStorage.getItem('brazada.player_sound')).toBe('beeps');

  fireEvent.click(screen.getByRole('button', { name: /Sonido: Pitidos/ }));
  expect(screen.getByRole('button', { name: /Sonido: Silencio/ })).toBeTruthy();
  expect(localStorage.getItem('brazada.player_sound')).toBe('mute');
});
