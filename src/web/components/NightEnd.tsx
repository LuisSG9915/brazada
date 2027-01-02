import { useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { lastSleepSound, playSleep, SLEEP_OPTIONS, SLEEP_PROBLEM } from '../sleep-sounds';
import { useNightPage } from '../night-page';

/** Final de una respiración empezada desde Buenas noches: seguir el ritual, sin cifras ni preguntas. */
export function NightEnd({ short }: { short: boolean }) {
  useNightPage();
  const [problem, setProblem] = useState('');
  const { track, ms } = lastSleepSound();

  async function play() {
    setProblem('');
    const s = await playSleep(track!);
    if (s.status === 'error' && s.error) setProblem(SLEEP_PROBLEM[s.error]);
    else navigateBack('/sonidos-dormir');
  }

  return (
    <main class="screen-enter night-ritual night-end">
      <h1>Listo por hoy</h1>
      <p class="night-copy">{short ? 'Menos de 30 segundos: no se guardó.' : 'Tu respiración quedó guardada.'}</p>
      {track ? (
        <>
          <button type="button" class="night-btn primary full" onClick={() => void play()}>
            Poner {track.title} · {SLEEP_OPTIONS.find((o) => o.ms === ms)!.label}
          </button>
          <a class="night-btn full" href="/sonidos-dormir">
            Elegir otro sonido
          </a>
        </>
      ) : (
        <a class="night-btn primary full" href="/sonidos-dormir">
          Elegir un sonido
        </a>
      )}
      {problem && (
        <p class="night-saved" role="alert">
          {problem}
        </p>
      )}
      <a class="night-link" href="/">
        Terminar en silencio
      </a>
    </main>
  );
}
