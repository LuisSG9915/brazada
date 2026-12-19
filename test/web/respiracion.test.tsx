import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/preact';

const save = vi.fn(async (..._a: any[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));
const sound = vi.hoisted(() => ({
  prepare: vi.fn(async () => true), start: vi.fn(), update: vi.fn(), setMuted: vi.fn(), bell: vi.fn(), stop: vi.fn(),
}));
vi.mock('../../src/web/breath/audio', () => ({ createBreathSound: () => sound }));

import { Respiracion } from '../../src/web/screens/Respiracion';
import { localDb } from '../../src/web/db/local';
import { todayLocal } from '../../src/web/today';

const vibrate = vi.fn((..._a: any[]) => true);

beforeEach(async () => {
  save.mockClear();
  vibrate.mockClear();
  for (const f of Object.values(sound)) f.mockClear();
  localStorage.clear();
  await localDb.table('profile').clear();
  await localDb.table('wellness').clear();
  await localDb.table('workout').clear();
  vi.useFakeTimers();
});

afterEach(async () => {
  // Desmonta y vacía los efectos pendientes aquí: si no, el cleanup del test anterior cae en el siguiente.
  await act(async () => { cleanup(); });
  vi.useRealTimers();
  delete (navigator as any).vibrate;
});

const phaseText = () => document.querySelector('.breath-phase')?.textContent ?? '';
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
/** Vacía renders y la cadena guardado → syncNow → estado. */
const flush = async () => {
  await act(async () => {});
  await act(async () => { await Promise.resolve(); });
};
// Cuenta 3-2-1; el segundo tick deja que el render del cambio a «running» arranque el bucle.
const start = () => { click('Empezar'); tick(3100); tick(100); };
const showControls = () => click('Mostrar controles');

it('ofrece los protocolos por intención y las duraciones', () => {
  render(<Respiracion />);
  for (const h of ['Calmar', 'Dormir', 'Enfoque', 'Recuperar', 'Equilibrio', 'Libre']) expect(screen.getByRole('heading', { name: h })).toBeTruthy();
  for (const n of ['Caja 4-4-4-4', '4-7-8', 'Suave 4-6', 'Suspiro fisiológico', 'Coherente 5.5', 'Bajar tras entrenar', 'Modo libre']) {
    expect(screen.getByRole('button', { name: n })).toBeTruthy();
  }
  for (const m of ['1 min', '3 min', '5 min', '10 min']) expect(screen.getByRole('button', { name: m })).toBeTruthy();
  expect(screen.getByText(/Inhala, sostén, exhala/)).toBeTruthy();
  expect(screen.getByText(/Entra por la nariz, sale por la nariz/)).toBeTruthy();
});

it('Empezar abre la sesión a pantalla completa con cuenta 3-2-1 y luego la fase guía', () => {
  render(<Respiracion />);
  click('Empezar');
  expect(screen.queryByRole('heading', { name: '¿Qué necesitas?' })).toBeNull(); // sin pantalla de ajustes
  expect(phaseText()).toBe('Prepárate');
  expect(document.querySelector('.breath-count')?.textContent).toBe('3');
  tick(1100);
  expect(document.querySelector('.breath-count')?.textContent).toBe('2');
  tick(2000);
  expect(phaseText()).toBe('Inhala');
  expect(screen.getByText('1:04')).toBeTruthy(); // 4 ciclos de caja (64 s) más cercanos a 1 min
  expect(screen.getByText('Por la nariz')).toBeTruthy();
  tick(4000);
  expect(phaseText()).toBe('Sostén');
});

it('los controles aparecen con un toque y se ocultan con otro', () => {
  render(<Respiracion />);
  start();
  expect(screen.queryByRole('button', { name: 'Pausa' })).toBeNull();
  showControls();
  expect(screen.getByRole('button', { name: 'Pausa' })).toBeTruthy();
  click('Ocultar controles');
  expect(screen.queryByRole('button', { name: 'Pausa' })).toBeNull();
});

it('Pausa congela el tiempo exacto y Continuar lo retoma', () => {
  render(<Respiracion />);
  start();
  tick(10_000);
  showControls();
  click('Pausa');
  expect(phaseText()).toBe('En pausa');
  const left = document.querySelector('.breath-time')?.textContent;
  tick(30_000);
  expect(document.querySelector('.breath-time')?.textContent).toBe(left);
  click('Continuar');
  tick(2000);
  expect(phaseText()).not.toBe('En pausa');
  expect(document.querySelector('.breath-time')?.textContent).not.toBe(left);
});

it('completar guarda la sesión con ciclos, duración, ritmo guiado y origen, y muestra el resumen', async () => {
  render(<Respiracion />);
  start();
  await act(async () => { await vi.advanceTimersByTimeAsync(64_100); });
  await flush();
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith('practice_log', expect.objectContaining({
    kind: 'respiracion', pattern: 'caja', local_date: todayLocal(), cycles: 4, duration_sec: 64, minutes: 1.1,
    rate_guided: 3.8, trigger_context: 'manual',
  }));
  const row = save.mock.calls[0][1];
  expect(row.custom_phases).toBeUndefined();
  expect(row.mood_before).toBeUndefined();
  expect(screen.getByRole('heading', { name: 'Sesión completada' })).toBeTruthy();
  expect(screen.getByText('Ciclos').nextSibling?.textContent).toBe('4');
  expect(screen.getByText('3.8 resp/min')).toBeTruthy();
  expect(screen.queryByText(/XP/)).toBeNull();
});

it('Terminar antes de 30 s no guarda; después de 30 s guarda la sesión corta', async () => {
  const { unmount } = render(<Respiracion />);
  start();
  tick(10_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Sesión muy corta' })).toBeTruthy();
  unmount();

  render(<Respiracion />);
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save).toHaveBeenCalledWith('practice_log', expect.objectContaining({ pattern: 'caja', minutes: 0.7, cycles: 2, duration_sec: 40 }));
  expect(screen.getByRole('heading', { name: 'Sesión registrada' })).toBeTruthy();
});

it('cómo llegas y cómo sales: mood_before va en el registro y mood_after lo actualiza (mismo id)', async () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByRole('button', { name: 'Mal' })); // llega con ánimo 2
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ mood_before: 2 });
  const id = save.mock.calls[0][1].id;
  fireEvent.click(screen.getByRole('button', { name: 'Bien' })); // sale con ánimo 4
  await flush();
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1][1]).toMatchObject({ id, mood_before: 2, mood_after: 4 });
  expect(screen.getByText('Ánimo 2 → 4')).toBeTruthy();
});

it('+2 min alarga la sesión y Más lento / Más rápido cambian el ritmo desde el siguiente ciclo', () => {
  render(<Respiracion />);
  click('Suave 4-6');
  start();
  expect(screen.getByText('1:00')).toBeTruthy(); // 6 ciclos de 10 s = 60 s
  showControls();
  click('+2 min');
  tick(1000);
  expect(screen.getByText('2:59')).toBeTruthy(); // 12 ciclos más: 180 s, ~1 s transcurrido
  click('Más lento (+0.5 s)');
  expect(screen.getByText('Ritmo +0.5 s por fase')).toBeTruthy();
  tick(10_000); // termina el ciclo en curso y empieza el nuevo, con ritmo nuevo
  tick(3_000); // ~4.1 s dentro del ciclo nuevo: con el ritmo viejo ya exhalaría
  expect(phaseText()).toBe('Inhala');
  tick(1_000);
  expect(phaseText()).toBe('Exhala');
});

it('Más rápido no se ofrece si el ciclo bajaría de 4 s', () => {
  render(<Respiracion />);
  click('Suave 4-6');
  start();
  showControls();
  const faster = () => screen.getByRole('button', { name: 'Más rápido (−0.5 s)' }) as HTMLButtonElement;
  for (let i = 0; i < 5; i++) click('Más rápido (−0.5 s)'); // cada paso quita 1 s al ciclo: 10 → 5 s
  expect(faster().disabled).toBe(false);
  click('Más rápido (−0.5 s)'); // → 4 s, el mínimo
  expect(faster().disabled).toBe(true); // el siguiente sería un ciclo de 3 s
});

it('suspiro fisiológico: doble inhalación guiada y vía aérea por la boca al exhalar', () => {
  render(<Respiracion />);
  click('Suspiro fisiológico');
  start();
  expect(phaseText()).toBe('Inhala');
  tick(2000);
  expect(phaseText()).toBe('Un sorbo más');
  expect(screen.getByText('Por la nariz')).toBeTruthy();
  tick(1000);
  expect(phaseText()).toBe('Exhala');
  expect(screen.getByText('Suelta suave por la boca')).toBeTruthy();
});

it('la guía de vía aérea se puede ocultar', () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByLabelText('Mostrar por dónde respirar'));
  start();
  expect(screen.queryByText('Por la nariz')).toBeNull();
});

it('sin navigator.vibrate no se ofrece la opción de háptica', () => {
  render(<Respiracion />);
  expect(screen.queryByLabelText('Vibrar al cambiar de fase')).toBeNull();
});

it('háptica activada vibra al empezar cada fase y distinto en cada una', () => {
  (navigator as any).vibrate = vibrate;
  render(<Respiracion />);
  fireEvent.click(screen.getByLabelText('Vibrar al cambiar de fase'));
  start();
  expect(vibrate).toHaveBeenCalledTimes(1);
  const first = vibrate.mock.calls[0][0];
  tick(4000);
  expect(vibrate).toHaveBeenCalledTimes(2);
  expect(vibrate.mock.calls[1][0]).not.toEqual(first); // retener se siente distinto a inhalar
});

it('háptica apagada no vibra', () => {
  (navigator as any).vibrate = vibrate;
  render(<Respiracion />);
  start();
  tick(5000);
  expect(vibrate).not.toHaveBeenCalled();
});

it('caja escalable: 6 s por lado se guarda con sus fases', async () => {
  render(<Respiracion />);
  click('6 s');
  start();
  expect(screen.getByText('1:12')).toBeTruthy(); // ciclos de 24 s: 3 ciclos = 72 s
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  const row = save.mock.calls[0][1];
  expect(row).toMatchObject({ pattern: 'caja' });
  expect(JSON.parse(row.custom_phases).map((p: any) => p.ms)).toEqual([6000, 6000, 6000, 6000]);
});

it('modo libre: ritmo propio con cotas, se guarda con custom_phases y puede quedar como preset', async () => {
  render(<Respiracion />);
  click('Modo libre');
  const slider = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
  // Ciclo de 75 s: fuera de la cota de 60 s.
  fireEvent.input(slider('Inhala'), { target: { value: '15' } });
  fireEvent.input(slider('Sostén lleno'), { target: { value: '20' } });
  fireEvent.input(slider('Exhala'), { target: { value: '20' } });
  fireEvent.input(slider('Sostén vacío'), { target: { value: '20' } });
  expect(screen.getByRole('alert')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Guardar ritmo' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.input(slider('Inhala'), { target: { value: '4' } });
  fireEvent.input(slider('Sostén lleno'), { target: { value: '0' } });
  fireEvent.input(slider('Exhala'), { target: { value: '5' } });
  fireEvent.input(slider('Sostén vacío'), { target: { value: '0' } });
  expect(screen.queryByRole('alert')).toBeNull();
  click('Guardar ritmo');
  expect(screen.getByRole('button', { name: 'Mi ritmo 1' })).toBeTruthy();
  expect(JSON.parse(localStorage.getItem('breath-presets')!)).toHaveLength(1);
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  const row = save.mock.calls[0][1];
  expect(row.pattern).toBe('libre');
  expect(JSON.parse(row.custom_phases)).toEqual([{ type: 'inhale', ms: 4000 }, { type: 'exhale', ms: 5000 }]);
});

it('los sliders del modo libre no dejan bajar de un ciclo de 4 s', () => {
  render(<Respiracion />);
  click('Modo libre');
  expect((screen.getByLabelText('Inhala') as HTMLInputElement).min).toBe('2');
  expect((screen.getByLabelText('Exhala') as HTMLInputElement).min).toBe('2');
});

it('activación: adulto la ve, debe aceptar el aviso, y la sesión no pasa de 1 min', async () => {
  vi.useRealTimers(); // fake-indexeddb necesita temporizadores reales para resolver
  render(<Respiracion />);
  expect(screen.queryByRole('button', { name: 'Activación suave' })).toBeNull(); // aún no se sabe si es menor
  await screen.findByRole('button', { name: 'Activación suave' });
  vi.useFakeTimers();
  click('Activación suave');
  expect(screen.getByText(/nunca en el agua ni manejando/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: '3 min' })).toBeNull();
  expect(screen.getByRole('button', { name: '1 min' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Lo entiendo'));
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(false);
  start();
  showControls();
  expect(screen.queryByRole('button', { name: '+2 min' })).toBeNull();
});

it('activación: no se ofrece a menores', async () => {
  vi.useRealTimers();
  await localDb.table('profile').put({ id: 'profile', birth_date: '2015-01-01' });
  render(<Respiracion />);
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByRole('button', { name: 'Activación suave' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Suspiro fisiológico' })).toBeTruthy(); // el resto sí
});

it('respeta el origen del enlace: ?p=suspiro&t=sos', async () => {
  window.history.pushState({}, '', '/respiracion?p=suspiro&t=sos');
  render(<Respiracion />);
  expect(screen.getByRole('button', { name: 'Suspiro fisiológico' }).getAttribute('aria-pressed')).toBe('true');
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ pattern: 'suspiro', trigger_context: 'sos' });
  window.history.pushState({}, '', '/');
});

const enableSound = () => fireEvent.click(screen.getByLabelText('Sonido suave (acorde y oleaje)'));

it('el sonido viene apagado: no se toca el audio ni aparece el control en sesión', () => {
  render(<Respiracion />);
  expect((screen.getByLabelText('Sonido suave (acorde y oleaje)') as HTMLInputElement).checked).toBe(false);
  start();
  showControls();
  expect(sound.prepare).not.toHaveBeenCalled();
  expect(sound.start).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /sonido/i })).toBeNull();
});

it('con sonido: prepara el audio en el toque, arranca con campana al terminar la cuenta y sigue al pulmón', () => {
  render(<Respiracion />);
  enableSound();
  expect(JSON.parse(localStorage.getItem('breath-prefs')!).sound).toBe(true);
  click('Empezar');
  expect(sound.prepare).toHaveBeenCalledTimes(1);
  expect(sound.start).not.toHaveBeenCalled(); // durante la cuenta no suena
  tick(3100);
  tick(300);
  expect(sound.start).toHaveBeenCalledTimes(1);
  expect(sound.bell).toHaveBeenCalledWith('start');
  expect(sound.update).toHaveBeenCalled();
  tick(2000); // mitad de la inhalación de caja
  const [level, type] = sound.update.mock.calls.at(-1)!;
  expect(type).toBe('inhale');
  expect(level).toBeGreaterThan(0.3);
  // Se actualiza con cadencia, no en cada fotograma.
  const calls = sound.update.mock.calls.length;
  tick(1000);
  expect(sound.update.mock.calls.length - calls).toBeLessThanOrEqual(21);
});

it('completar suena la campana final y suelta el audio', async () => {
  render(<Respiracion />);
  enableSound();
  start();
  await act(async () => { await vi.advanceTimersByTimeAsync(64_200); });
  expect(sound.bell).toHaveBeenLastCalledWith('end');
  expect(sound.stop).toHaveBeenCalled();
});

it('terminar antes no suena la campana final pero sí corta el audio', async () => {
  render(<Respiracion />);
  enableSound();
  start();
  tick(5000);
  showControls();
  click('Terminar');
  await flush();
  expect(sound.bell).not.toHaveBeenCalledWith('end');
  expect(sound.stop).toHaveBeenCalled();
});

it('pausa silencia y continuar lo devuelve; silenciar y activar desde los controles', () => {
  render(<Respiracion />);
  enableSound();
  start();
  showControls();
  click('Pausa');
  expect(sound.setMuted).toHaveBeenLastCalledWith(true);
  click('Continuar');
  expect(sound.setMuted).toHaveBeenLastCalledWith(false);
  click('Silenciar sonido');
  expect(sound.stop).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Activar sonido' }).getAttribute('aria-pressed')).toBe('false');
  const updates = sound.update.mock.calls.length;
  tick(1000);
  expect(sound.update.mock.calls.length).toBe(updates); // silenciado: no se actualiza
  sound.start.mockClear();
  click('Activar sonido');
  expect(sound.start).toHaveBeenCalledTimes(1);
});

it('salir de la pantalla corta el audio', async () => {
  const { unmount } = render(<Respiracion />);
  enableSound();
  start();
  sound.stop.mockClear();
  await act(async () => { unmount(); });
  expect(sound.stop).toHaveBeenCalled();
});

it('cancelar durante la cuenta no arranca el audio', async () => {
  render(<Respiracion />);
  enableSound();
  click('Empezar');
  tick(1000);
  showControls();
  click('Terminar');
  await flush();
  expect(sound.start).not.toHaveBeenCalled();
  expect(sound.bell).not.toHaveBeenCalled();
});

const setVisibility = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};
afterEach(() => { delete (document as any).visibilityState; });

it('al irse a segundo plano la sesión se pausa y no cuenta ese tiempo', async () => {
  render(<Respiracion />);
  start();
  tick(5000);
  act(() => setVisibility('hidden'));
  expect(phaseText()).toBe('En pausa');
  tick(10 * 60_000);
  act(() => setVisibility('visible'));
  expect(save).not.toHaveBeenCalled(); // no se dio por completada
  expect(phaseText()).toBe('En pausa'); // espera a que la persona continúe
  showControls();
  click('Continuar');
  tick(1000);
  expect(phaseText()).not.toBe('En pausa');
});

it('si la app se oculta durante la cuenta 3-2-1, la cuenta reinicia al volver', () => {
  render(<Respiracion />);
  click('Empezar');
  tick(1500);
  act(() => setVisibility('hidden'));
  tick(5000);
  act(() => setVisibility('visible'));
  tick(100);
  expect(phaseText()).toBe('Prepárate');
  expect(document.querySelector('.breath-count')?.textContent).toBe('3');
});

it('?p=activacion no salta el veto a menores', async () => {
  vi.useRealTimers();
  await localDb.table('profile').put({ id: 'profile', birth_date: '2015-01-01' });
  window.history.pushState({}, '', '/respiracion?p=activacion');
  render(<Respiracion />);
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(true); // aún no se sabe
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByRole('button', { name: 'Activación suave' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Caja 4-4-4-4' }).getAttribute('aria-pressed')).toBe('true');
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(false);
  window.history.pushState({}, '', '/');
});

it('?p=activacion en un adulto la deja elegida y pide el aviso', async () => {
  vi.useRealTimers();
  window.history.pushState({}, '', '/respiracion?p=activacion');
  render(<Respiracion />);
  await screen.findByRole('button', { name: 'Activación suave' });
  expect(screen.getByRole('button', { name: 'Activación suave' }).getAttribute('aria-pressed')).toBe('true');
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(true); // falta «Lo entiendo»
  window.history.pushState({}, '', '/');
});

// ─── Fase 6: sugerido ahora y SOS ────────────────────────────────────────────
const putWellness = (row: Record<string, unknown>) => localDb.table('wellness').put({ id: todayLocal(), local_date: todayLocal(), ...row });
const sugerido = () => screen.getByRole('region', { name: 'Sugerido ahora' });

it('muestra «Sugerido ahora» con el motivo y un SOS de 90 s siempre a mano', async () => {
  vi.useRealTimers();
  await putWellness({ sleep_h: 7, mood: 4, stress: 2 });
  render(<Respiracion />);
  await screen.findByText(/Un rato de respiración pausada|Ya es de noche|Acabas de entrenar|Tu energía va baja/);
  expect(sugerido()).toBeTruthy();
  expect(screen.getByRole('button', { name: 'SOS · 90 s' })).toBeTruthy();
});

it('«Usar esta sugerencia» elige patrón y duración sin empezar', async () => {
  vi.useRealTimers();
  await putWellness({ sleep_h: 7, mood: 4, stress: 2, fatigue: 2 });
  // Entreno terminado hace 20 min → bajar 3 min
  const end = Date.now() - 20 * 60_000;
  await localDb.table('workout').put({ id: 'w1', local_date: todayLocal(), started_at: new Date(end - 30 * 60_000).toISOString(), duration_min: 30 });
  render(<Respiracion />);
  fireEvent.click(await screen.findByRole('button', { name: 'Usar esta sugerencia' }));
  expect(screen.getByRole('button', { name: 'Bajar tras entrenar' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: '3 min' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy(); // sigue en la pantalla previa
});

it('estrés alto: la sugerencia es SOS y empieza la cuenta en un toque; guarda con origen sos y 90 s', async () => {
  vi.useRealTimers();
  await putWellness({ stress: 6 });
  render(<Respiracion />);
  const go = await screen.findByRole('button', { name: 'Respirar 90 s ahora' });
  vi.useFakeTimers(); // el reloj de la sesión debe nacer bajo el reloj falso
  fireEvent.click(go);
  await flush();
  expect(phaseText()).toBe('Prepárate');
  tick(3100); tick(200);
  expect(phaseText()).toBe('Inhala');
  expect(screen.getByText('1:30')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(90_000); });
  await flush();
  expect(save).toHaveBeenCalledWith('practice_log', expect.objectContaining({
    pattern: 'suspiro', trigger_context: 'sos', cycles: 10, duration_sec: 90, minutes: 1.5,
  }));
});

it('ánimo bajo: junto al SOS aparece la línea de recursos de apoyo', async () => {
  vi.useRealTimers();
  await putWellness({ mood: 2 });
  render(<Respiracion />);
  await screen.findByRole('button', { name: 'Respirar 90 s ahora' });
  expect(within(sugerido()).getByText(/Línea de la Vida/)).toBeTruthy();
});

it('con solo estrés alto no se muestra la línea de crisis', async () => {
  vi.useRealTimers();
  await putWellness({ stress: 7 });
  render(<Respiracion />);
  await screen.findByRole('button', { name: 'Respirar 90 s ahora' });
  expect(within(sugerido()).queryByText(/Línea de la Vida/)).toBeNull();
});

it('el botón SOS · 90 s empieza ya con suspiro fisiológico', async () => {
  render(<Respiracion />);
  click('SOS · 90 s');
  await flush();
  expect(phaseText()).toBe('Prepárate');
  tick(3100); tick(200);
  expect(phaseText()).toBe('Inhala');
  tick(2000);
  expect(phaseText()).toBe('Un sorbo más'); // doble inhalación
});

it('el enlace del SOS (?p=suspiro&t=sos&m=1.5&go=1) arranca solo; sin go no', async () => {
  window.history.pushState({}, '', '/respiracion?p=suspiro&t=sos&m=1.5&go=1');
  const { unmount } = render(<Respiracion />);
  await flush();
  expect(phaseText()).toBe('Prepárate');
  await act(async () => { unmount(); });
  window.history.pushState({}, '', '/respiracion?p=suspiro&t=sos&m=1.5');
  render(<Respiracion />);
  await flush();
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '90 s' }).getAttribute('aria-pressed')).toBe('true');
  window.history.pushState({}, '', '/');
});

it('go=1 solo arranca solo con origen sos', async () => {
  window.history.pushState({}, '', '/respiracion?p=bajar&t=post_workout&m=3&go=1');
  render(<Respiracion />);
  await flush();
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy();
  window.history.pushState({}, '', '/');
});

it('?m= no salta el tope de 1 min de la activación', async () => {
  vi.useRealTimers();
  window.history.pushState({}, '', '/respiracion?p=activacion&m=5');
  render(<Respiracion />);
  await screen.findByRole('button', { name: 'Activación suave' });
  expect(screen.getByRole('button', { name: '1 min' }).getAttribute('aria-pressed')).toBe('true'); // se recortó
  fireEvent.click(screen.getByLabelText('Lo entiendo'));
  vi.useFakeTimers();
  start();
  expect(screen.getByText('1:00')).toBeTruthy();
  window.history.pushState({}, '', '/');
});

it('elegir a mano devuelve el origen a manual: no arrastra sos ni sugerencias', async () => {
  render(<Respiracion />);
  click('SOS · 90 s');
  await flush();
  tick(3100); tick(200);
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ trigger_context: 'sos' });
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
  save.mockClear();
  click('Caja 4-4-4-4');
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ pattern: 'caja', trigger_context: 'manual' });
});

it('cambiar solo la duración también suelta el origen sugerido', async () => {
  window.history.pushState({}, '', '/respiracion?p=bajar&t=post_workout&m=3');
  render(<Respiracion />);
  click('5 min');
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ pattern: 'bajar', trigger_context: 'manual' });
  window.history.pushState({}, '', '/');
});

it('ritmo guiado: al terminar antes sale del ritmo del patrón, no diluido por el ciclo a medias', async () => {
  render(<Respiracion />);
  start();
  tick(40_000); // 2 ciclos completos de 16 s y uno a medias
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ cycles: 2, rate_guided: 3.8 }); // 60 / 16 = 3.75
  expect(screen.getByText('3.8 resp/min')).toBeTruthy();
});

it('en pausa ya no se muestra la indicación de vía aérea', () => {
  render(<Respiracion />);
  start();
  expect(screen.getByText('Por la nariz')).toBeTruthy();
  showControls();
  click('Pausa');
  expect(phaseText()).toBe('En pausa');
  expect(screen.queryByText('Por la nariz')).toBeNull();
});
