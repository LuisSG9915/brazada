import type { WorkoutMusicControls } from '../use-workout-music';

/** Elegir la música de fondo de la rutina. Sin pistas no se muestra. */
export function WorkoutMusic({ music }: { music: WorkoutMusicControls }) {
  if (music.tracks.length === 0) return null;
  const options = [{ id: null, title: 'Ninguna' }, ...music.tracks];
  return (
    <>
      <p class="sublabel" id="pl-music">
        Música de fondo
      </p>
      <div class="chips" role="group" aria-labelledby="pl-music">
        {options.map((t) => (
          <button
            key={t.id ?? 'ninguna'}
            type="button"
            class={music.trackId === t.id ? 'chip on' : 'chip'}
            aria-pressed={music.trackId === t.id}
            onClick={() => music.choose(t.id)}
          >
            {t.title}
          </button>
        ))}
      </div>
      {music.trackId != null && (
        <label class="breath-slider">
          <span>Volumen de la música</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(music.volume * 100)}
            onInput={(e) => music.setVolume(Number(e.currentTarget.value) / 100)}
          />
        </label>
      )}
      <p class="muted field-hint">Baja cuando habla la voz.</p>
    </>
  );
}
