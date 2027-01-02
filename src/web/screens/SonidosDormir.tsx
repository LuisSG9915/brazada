import { useEffect, useState } from 'preact/hooks';
import { Capacitor } from '@capacitor/core';
import { MAX_SLEEP_MS, tracksOf, type AudioTrack } from '../../shared/audio-tracks';
import { getAudioEngine } from '../audio-engine';
import { navigateBack, parentRouteFor } from '../back';
import { IconBack, IconPause, IconPlay } from '../components/Icons';
import { SoundArt } from '../components/SoundArt';
import { useNightPage } from '../night-page';
import {
  clockAt,
  loadSleepPrefs,
  playSleep,
  saveSleepPrefs,
  SLEEP_OPTIONS,
  SLEEP_PROBLEM,
  sleepTrackOf,
  SOUND_ABOUT,
  timeLeft,
  useAudioEngineState,
  type SleepPrefs,
} from '../sleep-sounds';

/** Sonido de fondo que se apaga solo. Sigue sonando al salir de la pantalla. */
export function SonidosDormir() {
  useNightPage();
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

  // Lo que queda se recalcula solo: el motor no avisa cada minuto.
  const [, tick] = useState(0);
  useEffect(() => {
    if (!track) return;
    const id = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(id);
  }, [track]);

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
    await playSleep(t, left > 0 ? left : undefined);
  }

  function chooseTime(ms: number) {
    change({ ms });
    if (track) void engine.setSleepTimer(ms);
  }

  function chooseVolume(volume: number) {
    change({ volume });
    if (track) void engine.setVolume(volume);
  }

  /** Alarga lo que está sonando sin cambiar el tiempo preferido. */
  function addTime() {
    if (state.sleepAt == null) return;
    void engine.setSleepTimer(Math.min(state.sleepAt - Date.now() + 15 * 60_000, MAX_SLEEP_MS));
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

      <section class="sound-now" aria-label="Reproductor">
        {target && (
          <div class="sound-scene">
            <SoundArt id={target.id} />
          </div>
        )}
        <h2>{target ? target.title : 'Elige un sonido'}</h2>
        {track && state.sleepAt != null && <p class="sound-left">{timeLeft(state.sleepAt)}</p>}
        <p class="night-copy" role="status">
          {track && state.status === 'loading' && 'Cargando… '}
          {track && state.status === 'paused' && 'En pausa. '}
          {off}
        </p>
        {tried && state.status === 'error' && state.error && (
          <p class="night-saved" role="alert">
            {SLEEP_PROBLEM[state.error]}
          </p>
        )}
        {target && (
          <div class="sound-controls">
            {track && (
              <button type="button" class="night-btn sound-off" onClick={() => void engine.stop()}>
                Apagar
              </button>
            )}
            <button
              type="button"
              class="sound-big"
              aria-label={sounding ? 'Pausar' : track ? 'Seguir' : `Poner ${target.title}`}
              onClick={() => void toggle(target)}
            >
              {sounding ? <IconPause size={32} /> : <IconPlay size={32} />}
            </button>
            {track && (
              <button type="button" class="night-btn sound-more" onClick={addTime}>
                +15 min
              </button>
            )}
          </div>
        )}
      </section>

      <h2 class="night-title" id="sd-sounds">
        Sonidos
      </h2>
      <div class="night-sounds" role="group" aria-labelledby="sd-sounds">
        {sounds.map((t) => (
          <button
            key={t.id}
            type="button"
            class={`night-sound${target?.id === t.id ? ' on' : ''}`}
            aria-label={t.title}
            aria-describedby={`sound-${t.id}`}
            aria-pressed={sounding && track?.id === t.id}
            onClick={() => void toggle(t)}
          >
            <SoundArt id={t.id} />
            <strong>{t.title}</strong>
            <span id={`sound-${t.id}`}>{SOUND_ABOUT[t.id]}</span>
          </button>
        ))}
      </div>

      <h2 class="night-title" id="sd-time">
        Apagar dentro de
      </h2>
      <div class="sound-times" role="group" aria-labelledby="sd-time">
        {SLEEP_OPTIONS.map((o) => {
          // Con algo sonando son acciones: lo que manda es «Quedan».
          const on = !track && prefs.ms === o.ms;
          return (
            <button
              key={o.ms}
              type="button"
              class={`night-chip${on ? ' on' : ''}`}
              aria-pressed={on}
              onClick={() => chooseTime(o.ms)}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {prefs.ms === MAX_SLEEP_MS && <p class="night-copy">Tope de 8 horas.</p>}

      <label class="night-volume">
        <span class="night-title">Volumen</span>
        <span class="sound-range">
          <span aria-hidden="true">Bajo</span>
          <input
            type="range"
            aria-label="Volumen"
            min={0}
            max={100}
            step={5}
            value={Math.round(prefs.volume * 100)}
            onInput={(e) => chooseVolume(Number(e.currentTarget.value) / 100)}
          />
          <span aria-hidden="true">Alto</span>
        </span>
      </label>

      {engine.kind === 'web' && (
        <p class="night-copy">
          En este dispositivo el sonido puede cortarse al bloquear la pantalla.
          {Capacitor.isNativePlatform() && ' Actualiza la app para que siga sonando.'}
        </p>
      )}
    </main>
  );
}
