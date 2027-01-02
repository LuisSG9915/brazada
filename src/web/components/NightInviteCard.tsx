import { useState } from 'preact/hooks';
import { isNightHour } from '../../shared/breath/recommender';
import {
  BREATH_HREF,
  lastSleepSound,
  playSleep,
  prepareBreathAudio,
  SLEEP_PROBLEM,
  SLEEP_OPTIONS,
  sleepTrackOf,
  useAudioEngineState,
} from '../sleep-sounds';
import { hourInTz, todayLocal } from '../today';

/** En Hoy, de noche: lo de antes de dormir sin bajar hasta el final de la pantalla. */
export function NightInviteCard({ date }: { date: string }) {
  const state = useAudioEngineState();
  const [tried, setTried] = useState(false);
  const sounding = sleepTrackOf(state) && (state.status === 'playing' || state.status === 'loading');
  if (date !== todayLocal() || !isNightHour(hourInTz()) || sounding) return null;
  const { track, ms } = lastSleepSound();
  return (
    <section class="card night-invite" aria-label="Antes de dormir">
      <h2>¿Ya vas a dormir?</h2>
      {track && (
        <p class="muted">
          Lo último: {track.title}, {SLEEP_OPTIONS.find((o) => o.ms === ms)!.label}.
        </p>
      )}
      <div class="grid2">
        {track ? (
          <button
            type="button"
            class="night-btn primary"
            onClick={() => {
              setTried(true);
              void playSleep(track);
            }}
          >
            Poner {track.title}
          </button>
        ) : (
          <a class="night-btn primary" href="/sonidos-dormir?desde=hoy">
            Elegir un sonido
          </a>
        )}
        <a class="night-btn" href={BREATH_HREF} onClick={prepareBreathAudio}>
          Respirar 3 min
        </a>
      </div>
      {tried && state.status === 'error' && state.error && <p role="alert">{SLEEP_PROBLEM[state.error]}</p>}
    </section>
  );
}
