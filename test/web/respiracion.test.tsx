import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/preact';

const save = vi.fn(async (..._a: any[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));
const sound = vi.hoisted(() => ({
  prepare: vi.fn(async () => true),
  start: vi.fn(),
  setMode: vi.fn(),
  update: vi.fn(),
  setMuted: vi.fn(),
  bell: vi.fn(),
  phaseChime: vi.fn(),
  stop: vi.fn(),
}));
vi.mock('../../src/web/breath/audio', () => ({ createBreathSound: () => sound }));

const careMock = vi.hoisted(() => ({ value: null as { holds: string; hideActivation: boolean } | null }));
vi.mock('../../src/web/breath/use-care', () => ({ useBreathCare: () => careMock.value }));
const hourMock = vi.hoisted(() => vi.fn(() => 12));
vi.mock('../../src/web/today', async (orig) => ({ ...(await orig<any>()), hourInTz: () => hourMock() }));

import { Respiracion } from '../../src/web/screens/Respiracion';
import { localDb } from '../../src/web/db/local';
import { getAudioEngine } from '../../src/web/audio-engine';
import { todayLocal } from '../../src/web/today';
import { displayPhaseProgress } from '../../src/web/breath/use-run';

const vibrate = vi.fn((..._a: any[]) => true);

beforeEach(async () => {
  careMock.value = { holds: 'libre', hideActivation: false };
  hourMock.mockReturnValue(12);
  save.mockClear();
  vibrate.mockClear();
  for (const f of Object.values(sound)) f.mockClear();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  await localDb.table('profile').clear();
  await localDb.table('wellness').clear();
  await localDb.table('workout').clear();
  await localDb.table('practice_log').clear();
  vi.useFakeTimers();
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.useRealTimers();
  delete (navigator as any).vibrate;
});

const phaseText = () => document.querySelector('.breath-phase')?.textContent ?? '';
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const flush = async () => {
  await act(async () => {});
  await act(async () => {
    await Promise.resolve();
  });
};
const start = () => {
  click('Empezar');
  tick(3100);
  tick(100);
};
/** Caja durante 1 minuto: 4 ciclos de 16 s, fáciles de contar. */
const renderCaja = () => {
  const r = render(<Respiracion />);
  click(/Caja 4-4-4-4/);
  click('1 min');
  return r;
};
const groupNames = (group: string) =>
  [...screen.getByRole('group', { name: group }).querySelectorAll('.breath-pattern-name')].map((n) => n.textContent);
const pickMood = (name: string) =>
  fireEvent.click(within(screen.getByRole('region', { name: 'Cómo llegas' })).getByRole('button', { name }));
const showControls = () => click('Mostrar controles');
const openSettings = () => click('Ajustes');
const closeSettings = () => click('Listo');
const selectSoundscape = (label: 'Oleaje' | 'Acorde' | 'Campana' | 'Silencio') => {
  openSettings();
  click(label);
  closeSettings();
};

it('muestra la cuadrícula completa de protocolos visibles con diagramas de ritmo y duraciones', () => {
  renderCaja();
  for (const n of [
    /Caja 4-4-4-4/,
    /4-7-8/,
    /Suave 4-6/,
    /Suspiro fisiológico/,
    /Coherente 5\.5/,
    /Bajar tras entrenar/,
    /Modo libre/,
  ]) {
    expect(screen.getByRole('button', { name: n })).toBeTruthy();
  }
  for (const m of ['1 min', '90 s', '3 min', '5 min', '10 min']) {
    expect(screen.getByRole('button', { name: m })).toBeTruthy();
  }
  expect(screen.getByText(/Inhala, sostén, exhala/)).toBeTruthy();
  expect(screen.getByText(/Entra por la nariz, sale por la nariz/)).toBeTruthy();
  expect(document.querySelectorAll('.breath-diagram').length).toBeGreaterThanOrEqual(7);
});

it('Empezar abre la sesión a pantalla completa con cuenta 3-2-1, ciclo y barra de fase accesible', () => {
  renderCaja();
  click('Empezar');
  expect(screen.queryByRole('heading', { name: 'Elige un ritmo' })).toBeNull();
  expect(phaseText()).toBe('Prepárate');
  expect(document.querySelector('.breath-count')?.textContent).toBe('3');
  tick(1100);
  expect(document.querySelector('.breath-count')?.textContent).toBe('2');
  tick(2000);
  expect(phaseText()).toBe('Inhala');
  expect(screen.getByText('1:04')).toBeTruthy();
  expect(screen.getByText('Ciclo 1 de 4')).toBeTruthy();
  expect(screen.getByRole('progressbar', { name: 'Avance de fase' })).toBeTruthy();
  expect(screen.getByText('Por la nariz')).toBeTruthy();
  tick(4000);
  expect(phaseText()).toBe('Sostén');
});

it('displayPhaseProgress unifica inhale + inhale_topup sin saltar a 0% en medio del suspiro', () => {
  const suspiro = [
    { type: 'inhale' as const, ms: 2000 },
    { type: 'inhale_topup' as const, ms: 1000 },
    { type: 'exhale' as const, ms: 6000 },
  ];
  const endFirst = displayPhaseProgress(suspiro, 0, 1);
  const startTopup = displayPhaseProgress(suspiro, 1, 0);
  const endTopup = displayPhaseProgress(suspiro, 1, 1);
  expect(endFirst.progress).toBeCloseTo(2 / 3);
  expect(startTopup.progress).toBeCloseTo(2 / 3);
  expect(endTopup.progress).toBeCloseTo(1);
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
  renderCaja();
  start();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(64_100);
  });
  await flush();
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(
    'practice_log',
    expect.objectContaining({
      kind: 'respiracion',
      pattern: 'caja',
      local_date: todayLocal(),
      cycles: 4,
      duration_sec: 64,
      minutes: 1.1,
      rate_guided: 3.8,
      trigger_context: 'manual',
    }),
  );
  const row = save.mock.calls[0][1];
  expect(row.custom_phases).toBeUndefined();
  expect(row.mood_before).toBeUndefined();
  expect(screen.getByRole('heading', { name: 'Sesión completada' })).toBeTruthy();
  expect(screen.getByText('Ciclos').nextSibling?.textContent).toBe('4');
  expect(screen.getByText('3.8 resp/min')).toBeTruthy();
  expect(screen.queryByText(/XP/)).toBeNull();
});

it('Terminar antes de 30 s no guarda; después de 30 s guarda la sesión corta', async () => {
  const { unmount } = renderCaja();
  start();
  tick(10_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Sesión muy corta' })).toBeTruthy();
  unmount();

  renderCaja();
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save).toHaveBeenCalledWith(
    'practice_log',
    expect.objectContaining({ pattern: 'caja', minutes: 0.7, cycles: 2, duration_sec: 40 }),
  );
  expect(screen.getByRole('heading', { name: 'Sesión registrada' })).toBeTruthy();
});

it('ánimo a la vista: mood_before 2 muestra línea de crisis y mood_after actualiza el mismo id', async () => {
  render(<Respiracion />);
  pickMood('Mal');
  expect(within(screen.getByRole('region', { name: 'Cómo llegas' })).getByText(/Línea de la Vida/)).toBeTruthy();

  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ mood_before: 2 });
  const id = save.mock.calls[0][1].id;
  fireEvent.click(screen.getByRole('button', { name: 'Bien' }));
  await flush();
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1][1]).toMatchObject({ id, mood_before: 2, mood_after: 4 });
  expect(screen.getByText('Ánimo 2 → 4')).toBeTruthy();
});

it('Otra vez reinicia moodBefore y trigger_context a manual para no duplicar SOS ni estrés', async () => {
  render(<Respiracion />);
  pickMood('Mal');
  click('SOS · 90 s');
  await flush();
  tick(3100);
  tick(200);
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ trigger_context: 'sos', mood_before: 2 });

  save.mockClear();
  click('Otra vez');
  tick(3100);
  tick(200);
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ trigger_context: 'manual' });
  expect(save.mock.calls[0][1].mood_before).toBeUndefined();
});

it('+2 min alarga la sesión (también en pausa) y Más lento / Más rápido cambian el ritmo', () => {
  renderCaja();
  click(/Suave 4-6/);
  start();
  expect(screen.getByText('1:00')).toBeTruthy();
  expect(screen.getByText('Ciclo 1 de 6')).toBeTruthy();
  showControls();
  click('+2 min');
  tick(1000);
  expect(screen.getByText('2:59')).toBeTruthy();
  expect(screen.getByText('Ciclo 1 de 18')).toBeTruthy();
  click('Más lento (+0.5 s)');
  expect(screen.getByText('Ritmo +0.5 s por fase')).toBeTruthy();
  expect(screen.getByText('Ciclo 1 de 16')).toBeTruthy(); // 170 s que faltan entre 11 s, sin alargar la sesión
  tick(10_000);
  tick(3_000);
  expect(phaseText()).toBe('Inhala');
  tick(1_000);
  expect(phaseText()).toBe('Exhala');

  // +2 min en pausa actualiza el contador inmediatamente sin reanudar.
  click('Pausa');
  const beforePauseExtend = screen.getByText(/^\d+:\d{2}$/).textContent;
  click('+2 min');
  expect(screen.getByText(/^\d+:\d{2}$/).textContent).not.toBe(beforePauseExtend);
});

it('Más rápido no se ofrece si el ciclo bajaría de 4 s', () => {
  render(<Respiracion />);
  click(/Suave 4-6/);
  click('1 min');
  start();
  showControls();
  const faster = () => screen.getByRole('button', { name: 'Más rápido (−0.5 s)' }) as HTMLButtonElement;
  for (let i = 0; i < 5; i++) click('Más rápido (−0.5 s)');
  expect(faster().disabled).toBe(false);
  click('Más rápido (−0.5 s)');
  expect(faster().disabled).toBe(true);
});

it('suspiro fisiológico: doble inhalación guiada y vía aérea por la boca al exhalar', () => {
  render(<Respiracion />);
  click(/Suspiro fisiológico/);
  start();
  expect(phaseText()).toBe('Inhala');
  tick(2000);
  expect(phaseText()).toBe('Un sorbo más');
  expect(screen.getByText('Por la nariz')).toBeTruthy();
  tick(1000);
  expect(phaseText()).toBe('Exhala');
  expect(screen.getByText('Suelta suave por la boca')).toBeTruthy();
});

it('la guía de vía aérea se puede ocultar desde Ajustes', () => {
  render(<Respiracion />);
  openSettings();
  fireEvent.click(screen.getByLabelText('Mostrar por dónde respirar'));
  closeSettings();
  start();
  expect(screen.queryByText('Por la nariz')).toBeNull();
});

it('sin navigator.vibrate no se ofrece el interruptor de vibración', () => {
  render(<Respiracion />);
  openSettings();
  expect(screen.queryByLabelText('Vibrar al cambiar de fase')).toBeNull();
  expect(screen.getByText(/no soporta vibración/)).toBeTruthy();
});

it('háptica activada vibra al empezar cada fase y distinto en cada una', () => {
  (navigator as any).vibrate = vibrate;
  renderCaja();
  openSettings();
  fireEvent.click(screen.getByLabelText('Vibrar al cambiar de fase'));
  closeSettings();
  start();
  expect(vibrate).toHaveBeenCalledTimes(1);
  const first = vibrate.mock.calls[0][0];
  tick(4000);
  expect(vibrate).toHaveBeenCalledTimes(2);
  expect(vibrate.mock.calls[1][0]).not.toEqual(first);
});

it('háptica apagada no vibra', () => {
  (navigator as any).vibrate = vibrate;
  render(<Respiracion />);
  start();
  tick(5000);
  expect(vibrate).not.toHaveBeenCalled();
});

it('caja escalable: 6 s por lado se guarda con sus fases', async () => {
  renderCaja();
  click('6 s');
  start();
  expect(screen.getByText('1:12')).toBeTruthy();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  const row = save.mock.calls[0][1];
  expect(row).toMatchObject({ pattern: 'caja' });
  expect(JSON.parse(row.custom_phases).map((p: any) => p.ms)).toEqual([6000, 6000, 6000, 6000]);
});

it('modo libre: cotas de seguridad, CRUD de presets nombrados y tope de 6 sin borrar en silencio', async () => {
  render(<Respiracion />);
  click(/Modo libre/);
  const slider = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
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

  const nameInput = screen.getByLabelText('Nombre del ritmo') as HTMLInputElement;
  fireEvent.input(nameInput, { target: { value: 'Tarde tranquila' } });
  click('Guardar ritmo');
  expect(screen.getByRole('button', { name: 'Tarde tranquila' })).toBeTruthy();

  click('Renombrar Tarde tranquila');
  fireEvent.input(screen.getByLabelText('Nuevo nombre para Tarde tranquila'), { target: { value: 'Pausa 4-5' } });
  click('Guardar');
  expect(screen.getByRole('button', { name: 'Pausa 4-5' })).toBeTruthy();

  for (let i = 2; i <= 6; i++) {
    fireEvent.input(nameInput, { target: { value: `Extra ${i}` } });
    click('Guardar ritmo');
  }
  expect(screen.getByText(/6\/6 guardados/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Guardar ritmo' }) as HTMLButtonElement).disabled).toBe(true);

  click('Borrar Extra 6');
  expect(screen.queryByRole('button', { name: 'Extra 6' })).toBeNull();

  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  const row = save.mock.calls[0][1];
  expect(row.pattern).toBe('libre');
  expect(JSON.parse(row.custom_phases)).toEqual([
    { type: 'inhale', ms: 4000 },
    { type: 'exhale', ms: 5000 },
  ]);
});

it('activación: adulto confirmado la ve, debe aceptar aviso y la sesión no pasa de 1 min', async () => {
  vi.useRealTimers();
  await localDb.table('profile').put({ id: 'profile', birth_date: '1990-01-01' });
  render(<Respiracion />);
  expect(screen.queryByRole('button', { name: /Activación suave/ })).toBeNull();
  await screen.findByRole('button', { name: /Activación suave/ });
  vi.useFakeTimers();
  expect(groupNames('Sin retener el aire').at(-1)).toBe('Activación suave');
  click(/Activación suave/);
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

it('activación: fail-closed sin birth_date y bloqueada para menores', async () => {
  vi.useRealTimers();
  // Sin birth_date (fail-closed)
  const { unmount } = render(<Respiracion />);
  await new Promise((r) => setTimeout(r, 80));
  expect(screen.queryByRole('button', { name: /Activación suave/ })).toBeNull();
  unmount();

  // Perfil menor
  await localDb.table('profile').put({ id: 'profile', birth_date: '2015-01-01' });
  render(<Respiracion />);
  await new Promise((r) => setTimeout(r, 80));
  expect(screen.queryByRole('button', { name: /Activación suave/ })).toBeNull();
  for (const n of [/Suspiro fisiológico/, /Para empezar/, /Labios/, /Pausa breve/, /Descanso al exhalar/, /Oceánica/])
    expect(screen.getByRole('button', { name: n })).toBeTruthy();
});

it('respeta el origen del enlace: ?p=suspiro&t=sos', async () => {
  window.history.pushState({}, '', '/respiracion?p=suspiro&t=sos');
  render(<Respiracion />);
  expect(screen.getByRole('button', { name: /Suspiro fisiológico/ }).getAttribute('aria-pressed')).toBe('true');
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ pattern: 'suspiro', trigger_context: 'sos' });
});

it('empezar en silencio no arranca audio pero permite activarlo a mitad de sesión', () => {
  render(<Respiracion />);
  start();
  expect(sound.prepare).not.toHaveBeenCalled();
  expect(sound.start).not.toHaveBeenCalled();
  showControls();
  const btn = screen.getByRole('button', { name: 'Activar sonido' });
  expect(btn.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(btn);
  expect(sound.prepare).toHaveBeenCalledTimes(1);
  expect(sound.setMode).toHaveBeenCalledWith('oleaje');
  expect(screen.getByRole('button', { name: 'Silenciar sonido' }).getAttribute('aria-pressed')).toBe('true');
});

it('con paisaje sonoro oleaje: prepara audio en el toque, arranca con campana y sigue al pulmón', () => {
  render(<Respiracion />);
  selectSoundscape('Oleaje');
  expect(JSON.parse(localStorage.getItem('breath-prefs')!)).toMatchObject({ sound: true, soundscape: 'oleaje' });
  click('Empezar');
  expect(sound.prepare).toHaveBeenCalledTimes(1);
  expect(sound.start).not.toHaveBeenCalled();
  tick(3100);
  tick(300);
  expect(sound.start).toHaveBeenCalledWith('oleaje');
  expect(sound.bell).toHaveBeenCalledWith('start');
  expect(sound.update).toHaveBeenCalled();
});

it('modo campana suprime phaseChime inicial para no colisionar con bell(start) y suena en fases siguientes', () => {
  renderCaja();
  selectSoundscape('Campana');
  start();
  expect(sound.bell).toHaveBeenCalledWith('start');
  expect(sound.phaseChime).not.toHaveBeenCalled();
  tick(4100);
  expect(sound.phaseChime).toHaveBeenCalledWith('hold');
});

it('completar suena campana final; terminar antes solo corta el audio; salir corta el audio', async () => {
  const { unmount } = renderCaja();
  selectSoundscape('Oleaje');
  start();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(64_200);
  });
  expect(sound.bell).toHaveBeenLastCalledWith('end');
  expect(sound.stop).toHaveBeenCalled();
  unmount();

  sound.bell.mockClear();
  sound.stop.mockClear();
  const r2 = renderCaja();
  selectSoundscape('Oleaje');
  start();
  tick(5000);
  showControls();
  click('Terminar');
  await flush();
  expect(sound.bell).not.toHaveBeenCalledWith('end');
  expect(sound.stop).toHaveBeenCalled();
  await act(async () => {
    r2.unmount();
  });
});

it('pausa silencia y continuar lo devuelve; cambiar paisaje en vivo llama setMode', () => {
  render(<Respiracion />);
  selectSoundscape('Oleaje');
  start();
  showControls();
  click('Pausa');
  expect(sound.setMuted).toHaveBeenLastCalledWith(true);
  click('Continuar');
  expect(sound.setMuted).toHaveBeenLastCalledWith(false);
  click('Acorde');
  expect(sound.setMode).toHaveBeenLastCalledWith('acorde');
});

const setVisibility = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};
afterEach(() => {
  delete (document as any).visibilityState;
});

it('al irse a segundo plano la sesión se pausa y muestra controles automáticamente', async () => {
  render(<Respiracion />);
  start();
  tick(5000);
  act(() => setVisibility('hidden'));
  expect(phaseText()).toBe('En pausa');
  // Los controles aparecen automáticamente sin requerir toque previo.
  expect(screen.getByRole('button', { name: 'Continuar' })).toBeTruthy();
  tick(10 * 60_000);
  act(() => setVisibility('visible'));
  expect(save).not.toHaveBeenCalled();
  expect(phaseText()).toBe('En pausa');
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

it('?p=activacion no salta el veto a menores ni a perfiles sin fecha de nacimiento', async () => {
  vi.useRealTimers();
  await localDb.table('profile').put({ id: 'profile', birth_date: '2015-01-01' });
  window.history.pushState({}, '', '/respiracion?p=activacion');
  render(<Respiracion />);
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(true);
  await new Promise((r) => setTimeout(r, 80));
  expect(screen.queryByRole('button', { name: /Activación suave/ })).toBeNull();
  expect(screen.getByRole('button', { name: /Coherente 5\.5/ }).getAttribute('aria-pressed')).toBe('true');
});

it('?p=activacion en un adulto confirmado la deja elegida y pide el aviso', async () => {
  vi.useRealTimers();
  await localDb.table('profile').put({ id: 'profile', birth_date: '1990-01-01' });
  window.history.pushState({}, '', '/respiracion?p=activacion');
  render(<Respiracion />);
  await screen.findByRole('button', { name: /Activación suave/ });
  expect(screen.getByRole('button', { name: /Activación suave/ }).getAttribute('aria-pressed')).toBe('true');
  expect((screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement).disabled).toBe(true);
});

const putWellness = (row: Record<string, unknown>) =>
  localDb.table('wellness').put({ id: todayLocal(), local_date: todayLocal(), ...row });
const sugerido = () => screen.getByRole('region', { name: 'Sugerido ahora' });

it('hero «Sugerido ahora»: «Ajustar» carga sin iniciar; «Empezar ahora» inicia en 1 toque', async () => {
  vi.useRealTimers();
  await putWellness({ sleep_h: 7, mood: 4, stress: 2, fatigue: 2 });
  const end = Date.now() - 20 * 60_000;
  await localDb.table('workout').put({
    id: 'w1',
    local_date: todayLocal(),
    started_at: new Date(end - 30 * 60_000).toISOString(),
    duration_min: 30,
  });
  render(<Respiracion />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ajustar' }));
  expect(screen.getByRole('button', { name: /Bajar tras entrenar/ }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: '3 min' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Empezar ahora' }));
  expect(phaseText()).toBe('Prepárate');
});

it('estrés alto: la sugerencia es SOS sin botón duplicado en subbar y arranca en un toque', async () => {
  vi.useRealTimers();
  await putWellness({ stress: 6 });
  render(<Respiracion />);
  const go = await screen.findByRole('button', { name: 'Respirar 90 s ahora' });
  expect(screen.queryByRole('button', { name: 'SOS · 90 s' })).toBeNull();
  vi.useFakeTimers();
  fireEvent.click(go);
  expect(phaseText()).toBe('Prepárate');
  tick(3100);
  tick(200);
  expect(phaseText()).toBe('Inhala');
  expect(screen.getByText('1:30')).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(90_000);
  });
  await flush();
  expect(save).toHaveBeenCalledWith(
    'practice_log',
    expect.objectContaining({
      pattern: 'suspiro',
      trigger_context: 'sos',
      cycles: 10,
      duration_sec: 90,
      minutes: 1.5,
    }),
  );
});

it('ánimo bajo en wellness: muestra línea de apoyo; solo estrés alto no la muestra', async () => {
  vi.useRealTimers();
  await putWellness({ mood: 2 });
  const r1 = render(<Respiracion />);
  await screen.findByRole('button', { name: 'Respirar 90 s ahora' });
  expect(within(sugerido()).getByText(/Línea de la Vida/)).toBeTruthy();
  r1.unmount();

  await putWellness({ stress: 7, mood: 4 });
  render(<Respiracion />);
  await screen.findByRole('button', { name: 'Respirar 90 s ahora' });
  expect(within(sugerido()).queryByText(/Línea de la Vida/)).toBeNull();
});

it('enlace SOS (?p=suspiro&t=sos&m=1.5&go=1) arranca solo; sin go no; go=1 solo con sos', async () => {
  window.history.pushState({}, '', '/respiracion?p=suspiro&t=sos&m=1.5&go=1');
  const r1 = render(<Respiracion />);
  await flush();
  expect(phaseText()).toBe('Prepárate');
  await act(async () => {
    r1.unmount();
  });

  window.history.pushState({}, '', '/respiracion?p=suspiro&t=sos&m=1.5');
  const r2 = render(<Respiracion />);
  await flush();
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '90 s' }).getAttribute('aria-pressed')).toBe('true');
  r2.unmount();

  window.history.pushState({}, '', '/respiracion?p=bajar&t=post_workout&m=3&go=1');
  render(<Respiracion />);
  await flush();
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy();
});

it('BreathHistoryCard muestra resumen semanal y sesiones recientes desde Dexie', async () => {
  vi.useRealTimers();
  const today = todayLocal();
  await localDb.table('practice_log').bulkPut([
    {
      id: 'h1',
      local_date: today,
      kind: 'respiracion',
      pattern: 'suave',
      minutes: 3,
      mood_before: 2,
      mood_after: 4,
      logged_at: `${today}T10:00:00.000Z`,
    },
    {
      id: 'h2',
      local_date: today,
      kind: 'respiracion',
      pattern: 'caja',
      minutes: 2,
      mood_before: 3,
      mood_after: 4,
      logged_at: `${today}T12:00:00.000Z`,
    },
  ]);
  render(<Respiracion />);
  await screen.findByText(/Esta semana · 2 sesiones · 5 min/);
  expect(screen.getByText(/Ánimo promedio \+1\.5 en 2 sesiones/)).toBeTruthy();
});

it('abre en Coherente 5.5 con 5 minutos y cada ritmo trae su duración', () => {
  render(<Respiracion />);
  const on = (name: string | RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
  expect(on(/Coherente 5\.5/)).toBe('true');
  expect(on('5 min')).toBe('true');
  click(/Suspiro fisiológico/);
  expect(on('90 s')).toBe('true');
  click(/Suave 4-6/);
  expect(on('3 min')).toBe('true');
  click('10 min');
  click(/Caja 4-4-4-4/);
  expect(on('10 min')).toBe('true'); // una duración elegida se respeta
});

it('el ánimo de arriba se guarda desde SOS sin ser obligatorio', async () => {
  render(<Respiracion />);
  pickMood('Regular');
  click('SOS · 90 s');
  tick(3100);
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ trigger_context: 'sos', mood_before: 3 });
});

it('cambiar la duración conserva el origen; cambiar el ritmo no', async () => {
  window.history.pushState({}, '', '/respiracion?p=suave&t=night&m=3');
  render(<Respiracion />);
  click('5 min');
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[0][1]).toMatchObject({ trigger_context: 'night' });
  cleanup();
  window.history.pushState({}, '', '/respiracion?p=suave&t=night&m=3');
  render(<Respiracion />);
  click(/Coherente 5\.5/);
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
  expect(save.mock.calls[1][1]).toMatchObject({ trigger_context: 'manual' });
});

it.each([
  [21, true],
  [4, true],
  [12, false],
])('a las %i h, el tema ámbar es %s y no cambia a media sesión', (hour, night) => {
  hourMock.mockReturnValue(hour);
  render(<Respiracion />);
  click('SOS · 90 s');
  tick(3200);
  hourMock.mockReturnValue(night ? 12 : 22);
  tick(5000);
  expect(!!document.querySelector('.breath-run.breath-night')).toBe(night);
});

it('separa los ritmos según tengan retención', () => {
  render(<Respiracion />);
  expect(groupNames('Sin retener el aire')).toEqual([
    'Para empezar 3-4',
    'Suave 4-6',
    'Suspiro fisiológico',
    'Labios fruncidos 2-4',
    'Coherente 5.5',
    'Oceánica 5-5',
    'Bajar tras entrenar',
  ]);
  expect(groupNames('Con retención')).toEqual([
    'Pausa breve 4-2-6',
    'Descanso al exhalar 5-5-2',
    'Caja 4-4-4-4',
    '4-7-8',
  ]);
  expect(groupNames('A tu medida')).toEqual(['Modo libre']);
});

it('avisa de respirar suave antes de empezar', () => {
  render(<Respiracion />);
  const nota = screen.getByText('Respira suave, sin llenar al máximo. Si te mareas, vuelve a tu ritmo normal.');
  const empezar = screen.getByRole('button', { name: 'Empezar' });
  expect(nota.compareDocumentPosition(empezar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('Labios fruncidos muestra su indicación al exhalar, salvo con la guía apagada', () => {
  const hint = () => document.querySelector('.breath-hint')?.textContent;
  const r = render(<Respiracion />);
  click(/Labios fruncidos/);
  start();
  tick(2000);
  expect(phaseText()).toBe('Exhala');
  expect(hint()).toBe('Como si soplaras una vela sin apagarla');
  r.unmount();

  render(<Respiracion />);
  openSettings();
  fireEvent.click(screen.getByLabelText('Mostrar por dónde respirar'));
  closeSettings();
  click(/Labios fruncidos/);
  start();
  tick(2000);
  expect(phaseText()).toBe('Exhala');
  expect(hint()).toBeUndefined();
});

it('guarda un ritmo nuevo con su id, sin fases propias', async () => {
  render(<Respiracion />);
  click(/Oceánica 5-5/);
  click('1 min');
  start();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_100);
  });
  await flush();
  expect(save).toHaveBeenCalledTimes(1);
  const row = save.mock.calls[0][1];
  expect(row).toMatchObject({ pattern: 'oceanica', cycles: 6, rate_guided: 6 });
  expect(row.custom_phases).toBeUndefined();
});

it('el historial muestra el nombre de un ritmo nuevo', async () => {
  vi.useRealTimers();
  const today = todayLocal();
  await localDb.table('practice_log').put({
    id: 'n1',
    local_date: today,
    kind: 'respiracion',
    pattern: 'oceanica',
    minutes: 1,
    logged_at: `${today}T10:00:00.000Z`,
  });
  render(<Respiracion />);
  await screen.findByText(/Esta semana · 1 sesi/);
  expect(screen.getByText('Oceánica 5-5', { selector: 'strong' })).toBeTruthy();
});

it('el historial nombra las prácticas intensas', async () => {
  vi.useRealTimers();
  const today = todayLocal();
  await localDb.table('practice_log').bulkPut(
    ['kapalabhati', 'rondas'].map((pattern, i) => ({
      id: `i${i}`,
      local_date: today,
      kind: 'respiracion',
      pattern,
      minutes: 4,
      logged_at: `${today}T1${i}:00:00.000Z`,
    })),
  );
  render(<Respiracion />);
  await screen.findByText(/Esta semana · 2 sesiones/);
  expect(screen.getByText('Kapalabhati', { selector: 'strong' })).toBeTruthy();
  expect(screen.getByText('Rondas con retención', { selector: 'strong' })).toBeTruthy();
});

it('la entrada a las prácticas intensas solo aparece con edad adulta confirmada', async () => {
  vi.useRealTimers();
  const link = () => screen.queryByRole('link', { name: /Prácticas intensas/ });
  const r1 = render(<Respiracion />);
  await new Promise((r) => setTimeout(r, 80));
  expect(link()).toBeNull(); // sin fecha de nacimiento
  r1.unmount();

  await localDb.table('profile').put({ id: 'profile', birth_date: '2015-01-01' });
  const r2 = render(<Respiracion />);
  await new Promise((r) => setTimeout(r, 80));
  expect(link()).toBeNull();
  r2.unmount();

  await localDb.table('profile').put({ id: 'profile', birth_date: '1990-01-01' });
  careMock.value = { holds: 'evitar', hideActivation: true }; // la pantalla explica por qué no
  render(<Respiracion />);
  const a = await screen.findByRole('link', { name: /Prácticas intensas.*Solo adultos, con riesgos/ });
  expect(a.getAttribute('href')).toBe('/respiracion/intensas');
});

it('un enlace a una práctica intensa abre Coherente sin empezar', async () => {
  window.history.pushState({}, '', '/respiracion?p=rondas&t=sos&go=1');
  render(<Respiracion />);
  await flush();
  expect(screen.getByRole('button', { name: /Coherente 5\.5/ }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy();
});

const endSession = async () => {
  start();
  tick(40_000);
  showControls();
  click('Terminar');
  await flush();
};

it('desde Buenas noches (t=night) el final es el de la noche', async () => {
  window.history.replaceState({}, '', '/respiracion?p=coherente&t=night&m=3');
  render(<Respiracion />);
  await endSession();
  expect(screen.getByRole('heading', { name: 'Listo por hoy' })).toBeTruthy();
  expect(screen.queryByText('¿Cómo te sientes ahora?')).toBeNull();
});

it('si respirar cortó un sonido para dormir, el resumen ofrece reponerlo', async () => {
  const engine = getAudioEngine('sleep');
  const idle = await engine.getState();
  const spy = vi.spyOn(engine, 'getState').mockResolvedValueOnce({ ...idle, status: 'playing', trackId: 'olas' });
  const play = vi.spyOn(engine, 'play').mockResolvedValue({ ...idle, status: 'playing', trackId: 'olas' });
  render(<Respiracion />);
  await endSession();
  await act(async () => {
    click('Volver a poner Olas');
  });
  expect(play).toHaveBeenCalledWith(expect.objectContaining({ track: expect.objectContaining({ id: 'olas' }) }));
  spy.mockRestore();
  play.mockRestore();
});

it('con el ritmo cambiado a uno sin retención, el final sigue siendo el de la noche', async () => {
  careMock.value = { holds: 'no', hideActivation: false };
  window.history.replaceState({}, '', '/respiracion?p=478&t=night&m=3');
  render(<Respiracion />);
  await flush();
  await endSession();
  expect(screen.getByRole('heading', { name: 'Listo por hoy' })).toBeTruthy();
});

it('de noche, una sesión muy corta dice que no se guardó', async () => {
  window.history.replaceState({}, '', '/respiracion?p=coherente&t=night&m=3');
  render(<Respiracion />);
  start();
  tick(10_000);
  showControls();
  click('Terminar');
  await flush();
  expect(screen.getByText('Menos de 30 segundos: no se guardó.')).toBeTruthy();
});

it('si reponer el sonido falla, lo dice y el botón sigue', async () => {
  const engine = getAudioEngine('sleep');
  const idle = await engine.getState();
  const spy = vi.spyOn(engine, 'getState').mockResolvedValueOnce({ ...idle, status: 'playing', trackId: 'olas' });
  const play = vi.spyOn(engine, 'play').mockResolvedValue({ ...idle, status: 'error', error: 'sin_conexion' });
  render(<Respiracion />);
  await endSession();
  await act(async () => {
    click('Volver a poner Olas');
  });
  expect(screen.getByRole('alert').textContent).toMatch(/Necesitas conexión/);
  expect(screen.getByRole('button', { name: 'Volver a poner Olas' })).toBeTruthy();
  spy.mockRestore();
  play.mockRestore();
});
