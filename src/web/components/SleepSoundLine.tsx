import { clockAt, sleepTrackOf, useAudioEngineState } from '../sleep-sounds';

/** En Hoy: el sonido para dormir que está sonando. Sin él no ocupa espacio. */
export function SleepSoundLine() {
  const state = useAudioEngineState();
  const track = sleepTrackOf(state);
  if (!track || state.status !== 'playing') return null;
  return (
    <a class="card week-link night-invite" href="/sonidos-dormir?desde=hoy">
      <strong>
        Sonando: {track.title}
        {state.sleepAt != null && ` · se apaga a las ${clockAt(state.sleepAt)}`}
      </strong>
    </a>
  );
}
