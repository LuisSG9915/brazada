import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/preact';

const saveMock = vi.fn(async (..._a: unknown[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  save: (...a: unknown[]) => saveMock(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import {
  PLAYER_AUDIO_PROFILE_KEY,
  PLAYER_SOUND_KEY,
  clearWorkoutMediaSession,
  loadAudioProfile,
  playDone,
  playGo,
  playTick,
  resetAudioContext,
  saveAudioProfile,
  setupWorkoutMediaSession,
  updateWorkoutMediaSession,
} from '../../src/web/workout-audio';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { ReproductorPiscina, type SwimDraft } from '../../src/web/screens/ReproductorPiscina';

type MockOscRecord = {
  type: OscillatorType;
  freq: number;
  startTime: number;
  peakGain: number;
};

function installMockAudioContext() {
  const tones: MockOscRecord[] = [];
  const ctx: any = {
    state: 'running',
    currentTime: 10,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    createOscillator: () => {
      const rec: MockOscRecord = { type: 'sine', freq: 0, startTime: 0, peakGain: 0 };
      const osc: any = {
        get type() {
          return rec.type;
        },
        set type(v: OscillatorType) {
          rec.type = v;
        },
        frequency: {
          setValueAtTime: (freq: number) => {
            rec.freq = freq;
          },
        },
        connect: (gainNode: any) => {
          gainNode._rec = rec;
          if (gainNode._peakGain > rec.peakGain) {
            rec.peakGain = gainNode._peakGain;
          }
        },
        start: (t: number) => {
          rec.startTime = t;
          tones.push(rec);
        },
        stop: vi.fn(),
      };
      return osc;
    },
    createGain: () => {
      const gainNode: any = {
        _rec: null as MockOscRecord | null,
        _peakGain: 0,
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: (val: number) => {
            if (val > gainNode._peakGain) gainNode._peakGain = val;
            if (gainNode._rec && val > gainNode._rec.peakGain) {
              gainNode._rec.peakGain = val;
            }
          },
        },
        connect: vi.fn(),
      };
      return gainNode;
    },
  };
  vi.stubGlobal('AudioContext', function MockAudioContext() {
    return ctx;
  } as any);
  resetAudioContext();
  return { ctx, tones };
}

function installMockMediaSession() {
  const handlers = new Map<string, MediaSessionActionHandler | null>();
  const mockMediaSession: any = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: vi.fn((action: string, handler: MediaSessionActionHandler | null) => {
      handlers.set(action, handler);
    }),
  };
  class MockMediaMetadata {
    title: string;
    artist: string;
    album: string;
    constructor(init: MediaMetadataInit = {}) {
      this.title = init.title ?? '';
      this.artist = init.artist ?? '';
      this.album = init.album ?? '';
    }
  }
  const origDesc = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    value: mockMediaSession,
  });
  vi.stubGlobal('MediaMetadata', MockMediaMetadata as any);

  return {
    mediaSession: mockMediaSession,
    handlers,
    trigger: (action: MediaSessionAction) => {
      const fn = handlers.get(action);
      if (!fn) throw new Error(`No handler registered for ${action}`);
      fn({ action } as MediaSessionActionDetails);
    },
    restore: () => {
      if (origDesc) Object.defineProperty(navigator, 'mediaSession', origDesc);
      else delete (navigator as any).mediaSession;
    },
  };
}

const gymDraft = {
  date: '2026-12-14',
  suggestionId: 'sug_audio_1',
  workout: {
    kind: 'gym',
    activity: 'casa',
    template_id: 'gym_audio_test',
    title: 'Fuerza manos libres',
    focus: 'casa',
    estimated_duration_min: 25,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [
      {
        exercise_id: 'fx_Pushup',
        name: 'Lagartijas',
        images: [],
        sets: 2,
        reps: 12,
        rir: 2,
        rest_s: 45,
        weight_kg: null,
      },
      {
        exercise_id: 'ex_plancha',
        name: 'Plancha',
        images: [],
        sets: 1,
        reps: 30,
        rir: 2,
        rest_s: 30,
      },
    ],
  },
};

const swimDraft: SwimDraft = {
  date: '2026-12-14',
  workout: {
    kind: 'swim',
    title: 'Series alberca',
    template_id: 'swim-audio-1',
    focus: 'tecnica',
    estimated_duration_min: 30,
    target_rpe: 6,
    rationale_es: 'ok',
    swim_blocks: [
      {
        block: 'calentamiento',
        reps: 2,
        distance_m: 100,
        stroke: 'libre',
        rest_s: 15,
        send_off_s: null,
        equipment: [],
      },
      { block: 'principal', reps: 2, distance_m: 50, stroke: 'crol', rest_s: null, send_off_s: 60, equipment: [] },
    ],
  },
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  saveMock.mockClear();
  resetAudioContext();
  await localDb.meta.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('workout-audio — perfil acústico de alberca (silbato)', () => {
  it('persiste el perfil acústico en localStorage con estándar por defecto', () => {
    expect(loadAudioProfile()).toBe('standard');
    saveAudioProfile('pool');
    expect(localStorage.getItem(PLAYER_AUDIO_PROFILE_KEY)).toBe('pool');
    expect(loadAudioProfile()).toBe('pool');
    saveAudioProfile('standard');
    expect(loadAudioProfile()).toBe('standard');
  });

  it('genera tonos armónicos duales de alta inteligibilidad (2.4–3.6 kHz) en perfil pool vs sine estándar', () => {
    const { tones } = installMockAudioContext();

    playTick('beeps', 'standard');
    expect(tones).toHaveLength(1);
    expect(tones[0].type).toBe('sine');
    expect(tones[0].freq).toBe(720);

    tones.length = 0;
    playTick('beeps', 'pool');
    expect(tones).toHaveLength(2);
    expect(tones.map((t) => t.type)).toEqual(['triangle', 'sine']);
    expect(tones[0].freq).toBeGreaterThanOrEqual(2400);
    expect(tones[1].freq).toBeGreaterThan(tones[0].freq);
    expect(tones[0].peakGain).toBeGreaterThan(0.2);

    // playGo en perfil pool dispara doble pulso de silbato (4 osciladores: 2 pulsos × 2 armónicos).
    tones.length = 0;
    playGo('beeps', 'pool');
    expect(tones).toHaveLength(4);
    expect(tones[2].startTime).toBeGreaterThan(tones[0].startTime);
    expect(tones[3].freq).toBeGreaterThanOrEqual(3000);

    // playDone en perfil pool dispara triple pulso (6 osciladores).
    tones.length = 0;
    playDone('beeps', 'pool');
    expect(tones).toHaveLength(6);

    // En modo mute no dispara ningún oscilador ni siquiera en perfil pool.
    tones.length = 0;
    playTick('mute', 'pool');
    playGo('mute', 'pool');
    playDone('mute', 'pool');
    expect(tones).toHaveLength(0);
  });
});

describe('workout-audio — Media Session API lifecycle', () => {
  it('es no-op seguro cuando navigator.mediaSession no existe', () => {
    const origDesc = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: undefined });
    try {
      const cleanupFn = setupWorkoutMediaSession({
        title: 'Serie 1',
        onPlay: vi.fn(),
        onPause: vi.fn(),
        onNext: vi.fn(),
        onPrev: vi.fn(),
      });
      expect(() => updateWorkoutMediaSession({ title: 'Serie 2', playbackState: 'paused' })).not.toThrow();
      expect(() => cleanupFn()).not.toThrow();
      expect(() => clearWorkoutMediaSession()).not.toThrow();
    } finally {
      if (origDesc) Object.defineProperty(navigator, 'mediaSession', origDesc);
      else delete (navigator as any).mediaSession;
    }
  });

  it('configura MediaMetadata, playbackState, handlers y limpia correctamente', () => {
    const ms = installMockMediaSession();
    try {
      const onPlay = vi.fn();
      const onPause = vi.fn();
      const onNext = vi.fn();
      const onPrev = vi.fn();

      const teardown = setupWorkoutMediaSession({
        title: 'Lagartijas · Serie 1/2',
        artist: 'Fuerza manos libres',
        album: 'Tali Fitness',
        playbackState: 'playing',
        onPlay,
        onPause,
        onNext,
        onPrev,
      });

      expect(ms.mediaSession.metadata).toMatchObject({
        title: 'Lagartijas · Serie 1/2',
        artist: 'Fuerza manos libres',
        album: 'Tali Fitness',
      });
      expect(ms.mediaSession.playbackState).toBe('playing');

      ms.trigger('play');
      ms.trigger('pause');
      ms.trigger('nexttrack');
      ms.trigger('previoustrack');
      expect(onPlay).toHaveBeenCalledTimes(1);
      expect(onPause).toHaveBeenCalledTimes(1);
      expect(onNext).toHaveBeenCalledTimes(1);
      expect(onPrev).toHaveBeenCalledTimes(1);

      updateWorkoutMediaSession({ title: 'Descanso · Sigue Plancha', playbackState: 'paused' });
      expect(ms.mediaSession.metadata).toMatchObject({
        title: 'Descanso · Sigue Plancha',
        artist: 'Fuerza manos libres',
        album: 'Tali Fitness',
      });
      expect(ms.mediaSession.playbackState).toBe('paused');

      teardown();
      expect(ms.mediaSession.metadata).toBeNull();
      expect(ms.mediaSession.playbackState).toBe('none');
      expect(ms.handlers.get('play')).toBeNull();
      expect(ms.handlers.get('pause')).toBeNull();
      expect(ms.handlers.get('nexttrack')).toBeNull();
      expect(ms.handlers.get('previoustrack')).toBeNull();
    } finally {
      ms.restore();
    }
  });
});

describe('ReproductorRutina — Media Session y perfil acústico', () => {
  it('permite alternar perfil acústico silbato y controlar series con botones de Media Session', async () => {
    const ms = installMockMediaSession();
    try {
      await localDb.meta.put({ key: 'workout_draft', value: gymDraft });
      const { unmount } = render(<ReproductorRutina onDone={vi.fn()} />);

      expect(await screen.findByRole('heading', { level: 2, name: 'Lagartijas' })).toBeTruthy();

      // Toggle de perfil acústico estándar <-> silbato de alberca.
      const whistle = screen.getByRole('checkbox', { name: /Silbato fuerte/ }) as HTMLInputElement;
      fireEvent.click(whistle);
      expect(whistle.checked).toBe(true);
      expect(localStorage.getItem(PLAYER_AUDIO_PROFILE_KEY)).toBe('pool');

      // Media Session inicializada con el ejercicio actual.
      expect(ms.mediaSession.metadata).toMatchObject({
        title: 'Lagartijas · Serie 1/2',
        artist: 'Fuerza manos libres',
      });
      expect(ms.mediaSession.playbackState).toBe('playing');

      // pause / play desde audífonos o pantalla bloqueada.
      act(() => ms.trigger('pause'));
      await waitFor(() => expect(ms.mediaSession.playbackState).toBe('paused'));

      act(() => ms.trigger('play'));
      await waitFor(() => expect(ms.mediaSession.playbackState).toBe('playing'));

      // nexttrack completa la serie 1 y entra a descanso.
      act(() => ms.trigger('nexttrack'));
      expect(await screen.findByText('Descanso')).toBeTruthy();
      await waitFor(() => expect(ms.mediaSession.metadata?.title).toContain('Descanso'));

      // nexttrack durante descanso salta descanso y pasa a Serie 2 de 2.
      act(() => ms.trigger('nexttrack'));
      expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
      await waitFor(() => expect(ms.mediaSession.metadata?.title).toBe('Lagartijas · Serie 2/2'));

      // previoustrack regresa a Serie 1 de 2.
      act(() => ms.trigger('previoustrack'));
      expect(await screen.findByText('Serie 1 de 2')).toBeTruthy();

      unmount();
      await waitFor(() => expect(ms.mediaSession.playbackState).toBe('none'));
      expect(ms.mediaSession.metadata).toBeNull();
    } finally {
      ms.restore();
    }
  });
});

describe('ReproductorPiscina — Media Session y controles de audio/silbato', () => {
  it('expone toggles de audio y silbato en .pool-toggles y responde a play/pause/nexttrack', async () => {
    const ms = installMockMediaSession();
    try {
      const { unmount } = render(<ReproductorPiscina draft={swimDraft} onDone={vi.fn()} />);
      expect(screen.getByText('2 × 100 libre')).toBeTruthy();

      // Toggles de audio y perfil silbato dentro de .pool-toggles.
      const soundBtn = screen.getByRole('button', { name: /Audio: Voz/i });
      fireEvent.click(soundBtn);
      expect(screen.getByRole('button', { name: /Audio: Pitidos/i })).toBeTruthy();
      expect(localStorage.getItem(PLAYER_SOUND_KEY)).toBe('beeps');

      const whistleBtn = screen.getByRole('button', { name: /Perfil acústico: Estándar/i });
      fireEvent.click(whistleBtn);
      expect(screen.getByRole('button', { name: /Perfil acústico: Silbato alberca/i })).toBeTruthy();
      expect(localStorage.getItem(PLAYER_AUDIO_PROFILE_KEY)).toBe('pool');

      // Estado inicial: en la pared -> playbackState paused.
      expect(ms.mediaSession.playbackState).toBe('paused');
      expect(ms.mediaSession.metadata?.title).toContain('2 × 100 libre');

      // play desde Media Session arranca la repetición ("Nadando").
      act(() => ms.trigger('play'));
      expect(await screen.findByText(/Nadando · Rep 1\/2/)).toBeTruthy();
      await waitFor(() => expect(ms.mediaSession.playbackState).toBe('playing'));

      // pause desde Media Session marca llegada a la pared ("Descanso").
      act(() => ms.trigger('pause'));
      expect(await screen.findByText(/Descanso · Rep 2\/2/)).toBeTruthy();

      // nexttrack desde descanso salta el descanso y sale a nadar la rep 2.
      act(() => ms.trigger('nexttrack'));
      expect(await screen.findByText(/Nadando · Rep 2\/2/)).toBeTruthy();

      // nexttrack al terminar la última rep del bloque 1 avanza al bloque 2.
      act(() => ms.trigger('nexttrack'));
      expect(await screen.findByText('2 × 50 crol')).toBeTruthy();

      // Al terminar el entreno (summary) limpia Media Session.
      fireEvent.click(screen.getByText('Bloque listo ✓'));
      fireEvent.click(screen.getByRole('button', { name: 'Hice las 2' }));
      expect(await screen.findByText('Entreno terminado')).toBeTruthy();
      expect(ms.mediaSession.playbackState).toBe('none');
      expect(ms.mediaSession.metadata).toBeNull();

      unmount();
    } finally {
      ms.restore();
    }
  });

  it('con reloj de salida, «siguiente» no da por hecho el bloque; en la última repetición sí lo cierra', async () => {
    const ms = installMockMediaSession();
    try {
      const b = {
        block: 'principal',
        reps: 3,
        distance_m: 50,
        stroke: 'crol',
        rest_s: null,
        send_off_s: 60,
        equipment: [],
      };
      const d = {
        ...swimDraft,
        date: '2026-12-01',
        workout: { ...swimDraft.workout, swim_blocks: [b, { ...b, reps: 1, distance_m: 100 }] },
      } as typeof swimDraft;
      render(<ReproductorPiscina draft={d} onDone={vi.fn()} />);
      act(() => ms.trigger('play'));
      expect(await screen.findByText(/Rep 1\/3/)).toBeTruthy();
      act(() => ms.trigger('nexttrack'));
      expect(screen.getByText(/Próxima salida · Rep 1\/3/)).toBeTruthy();
      // Con la pregunta abierta, los audífonos no mueven nada.
      fireEvent.click(screen.getByText('Bloque listo ✓'));
      act(() => ms.trigger('pause'));
      act(() => ms.trigger('nexttrack'));
      fireEvent.click(screen.getByRole('button', { name: 'Hice 2' }));
      expect(await screen.findByText('1 × 100 crol')).toBeTruthy();
      act(() => ms.trigger('play'));
      await screen.findByText(/Próxima salida/);
      act(() => ms.trigger('nexttrack'));
      expect(await screen.findByText('Entreno terminado')).toBeTruthy();
    } finally {
      ms.restore();
    }
  });
});
