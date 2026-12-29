import { useState } from 'preact/hooks';
import { Capacitor } from '@capacitor/core';
import { MAX_SLEEP_MS, tracksOf, type AudioTrack } from '../../shared/audio-tracks';
import { getAudioEngine } from '../audio-engine';
import type { AudioEngineState } from '../audio-engine/types';
import { navigateBack, parentRouteFor } from '../back';
import { IconBack, IconPause, IconPlay } from '../components/Icons';
import {
  clockAt,
  loadSleepPrefs,
  saveSleepPrefs,
  SLEEP_OPTIONS,
  sleepTrackOf,
  useAudioEngineState,
  type SleepPrefs,
} from '../sleep-sounds';

const PROBLEM: Record<NonNullable<AudioEngineState['error']>, string> = {
  sin_conexion: 'Necesitas conexión la primera vez que uses este sonido.',
  bloqueado: 'Toca el sonido otra vez para que empiece.',
  no_disponible: 'No se pudo poner el sonido. Inténtalo otra vez.',
};

/** Sonido de fondo que se apaga solo. Sigue sonando al salir de la pantalla. */
export function SonidosDormir() {
  const engine = getAudioEngine('sleep');
  const state = useAudioEngineState();
  const [prefs, setPrefs] = useState(loadSleepPrefs);
  /** Un error de antes de abrir la pantalla era de otra cosa. */
  const [tried, setTried] = useState(false);

  const sounds = tracksOf('sleep');
  const track = sleepTrackOf(state);
  const sounding = track != null && (state.status === 'playing' || state.status === 'loading');
  const last = sounds.find((t) => t.id === prefs.sound);
  const back = parentRouteFor('/sonidos-dormir', location.search);

  const change = (p: Partial<SleepPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    saveSleepPrefs(next);
  };

  async function toggle(t: AudioTrack) {
    setTried(true);
    change({ sound: t.id });
    // Al abrir la pantalla quizá aún no se sabe qué suena.
    const now = await engine.getState();
    const current = sleepTrackOf(now);
    if (current?.id === t.id) {
      if (now.status !== 'paused') return void (await engine.pause());
      // Tras un rato en pausa el reproductor se cierra: entonces se pone de nuevo.
      if ((await engine.resume()).status !== 'idle') return;
    }
    const left = current && current.id !== t.id && now.sleepAt != null ? now.sleepAt - Date.now() : 0;
    await engine.play({ track: t, loop: true, volume: prefs.volume, sleepMs: left > 0 ? left : prefs.ms });
  }

  function chooseTime(ms: number) {
    change({ ms });
    if (track) void engine.setSleepTimer(ms);
  }

  function chooseVolume(volume: number) {
    change({ volume });
    if (track) void engine.setVolume(volume);
  }

  const off = track && state.sleepAt != null ? `Se apaga a las ${clockAt(state.sleepAt)}, bajando poco a poco.` : '';
  const target = track ?? last;

  return (
    <main class="screen-enter night-ritual">
      <header class="subbar night-subbar">
        <a
          class="back-btn"
          href={back}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack(back);
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Sonidos para dormir</h1>
        </div>
      </header>

      <section class="night-card" aria-label="Elegir sonido">
        <div class="night-sounds" role="group" aria-label="Sonidos">
          {sounds.map((t) => {
            const on = sounding && track?.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                class={`night-chip night-sound${track?.id === t.id ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() => void toggle(t)}
              >
                {on ? <IconPause size={18} /> : <IconPlay size={18} />}
                {t.title}
              </button>
            );
          })}
        </div>

        <h2 id="sd-time">Se apaga en</h2>
        <div class="night-moods" role="group" aria-labelledby="sd-time">
          {SLEEP_OPTIONS.map((o) => (
            <button
              key={o.ms}
              type="button"
              class={`night-chip${prefs.ms === o.ms ? ' on' : ''}`}
              aria-pressed={prefs.ms === o.ms}
              onClick={() => chooseTime(o.ms)}
            >
              {o.label}
            </button>
          ))}
        </div>
        {prefs.ms === MAX_SLEEP_MS && <p class="night-copy">Tope de 8 horas.</p>}

        <label class="night-volume">
          <span>Volumen</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(prefs.volume * 100)}
            onInput={(e) => chooseVolume(Number(e.currentTarget.value) / 100)}
          />
        </label>

        {target && (
          <button type="button" class="night-btn primary full" onClick={() => void toggle(target)}>
            {sounding ? 'Pausar' : track ? 'Seguir' : `Poner ${target.title}`}
          </button>
        )}
        <p class="night-copy" role="status">
          {track && state.status === 'loading' && 'Cargando… '}
          {track && state.status === 'paused' && 'En pausa. '}
          {off}
        </p>
        {tried && state.status === 'error' && state.error && (
          <p class="night-saved" role="alert">
            {PROBLEM[state.error]}
          </p>
        )}
      </section>

      {engine.kind === 'web' && (
        <p class="night-copy">
          En este dispositivo el sonido puede cortarse al bloquear la pantalla.
          {Capacitor.isNativePlatform() && ' Actualiza la app para que siga sonando.'}
        </p>
      )}
    </main>
  );
}
