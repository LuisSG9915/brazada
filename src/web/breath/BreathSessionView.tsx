import type { ArcPart } from '../../shared/breath/arc';
import { VOICE_LABEL, VOICE_MODES } from '../../shared/breath/voice';
import type { PhaseType } from '../../shared/breath/phases';
import { SOUNDSCAPE_LABEL, type SoundscapeId } from '../../shared/breath/sound';
import { COUNTDOWN_MS, type useBreathRun } from './use-run';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export const PHASE_TEXT: Record<PhaseType, string> = {
  inhale: 'Inhala',
  inhale_topup: 'Un sorbo más',
  hold: 'Sostén',
  exhale: 'Exhala',
};

const PART_LABEL: Record<ArcPart, string> = { entrada: 'Entrada', principal: 'Principal', cierre: 'Cierre' };
const PART_SPOKEN: Record<ArcPart, string> = { ...PART_LABEL, principal: 'Parte principal' };

export const VOICE_MISSING_NOTE =
  'La voz aún no está en este teléfono. Se descargará cuando tengas conexión; mientras, sigue el texto.';

const ACTIVE_SOUNDSCAPES: readonly SoundscapeId[] = ['oleaje', 'acorde', 'campana'];

/**
 * Sesión a pantalla completa: cuenta 3-2-1, orbe multicapa, anillo perimetral de avance total,
 * barra lineal accesible para movimiento reducido y dock compacto de 2 filas (entra en 320 px).
 */
export function BreathSessionView({
  run,
  night,
  patternLabel,
  airwayHintText,
  notice,
  controls,
  maxMin,
  onToggleControls,
}: {
  run: ReturnType<typeof useBreathRun>;
  night: boolean;
  patternLabel: string;
  airwayHintText: string | null;
  /** Aviso que se lee durante la cuenta 3-2-1. */
  notice: string | null;
  controls: boolean;
  maxMin: number | undefined;
  onToggleControls: () => void;
}) {
  const { view } = run;
  const counting = run.stage === 'countdown';
  const paused = run.stage === 'paused';
  const partStarts = view.part && view.cycle === 0 && view.phaseIdx === 0 ? `${PART_SPOKEN[view.part]}. ` : '';
  const statusText = counting
    ? `Empieza en ${view.count}`
    : paused
      ? 'En pausa'
      : `${partStarts}${view.spoken ? '' : PHASE_TEXT[view.type]}`.trim();

  return (
    <main class={`breath-run${night ? ' breath-night' : ''}${controls ? ' with-dock' : ''}`}>
      <div
        class="breath-tap"
        role="button"
        tabIndex={0}
        aria-label={controls ? 'Ocultar controles' : 'Mostrar controles'}
        onClick={onToggleControls}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleControls();
          }
        }}
      >
        {!counting && (
          <div class="breath-meta">
            <span class="breath-pattern-pill">{patternLabel}</span>
            <span class="breath-cycle num">
              {view.part && `${PART_LABEL[view.part]} · `}Ciclo {view.cycle + 1} de {view.totalCycles}
            </span>
          </div>
        )}

        <div class="breath-orb">
          <div class="breath-halo" ref={run.haloRef} aria-hidden="true" />
          <svg class="breath-ring" viewBox="0 0 100 100" aria-hidden="true">
            <circle class="breath-ring-bg" cx="50" cy="50" r="46" />
            <circle ref={run.ringRef} class="breath-ring-fg" cx="50" cy="50" r="46" />
          </svg>
          <div class="breath-circle" ref={run.circleRef} aria-hidden="true" />
        </div>

        {counting ? (
          <>
            <span class="breath-phase">Prepárate</span>
            <span class="num breath-count">{view.count}</span>
            {notice && (
              <p class="breath-notice" aria-hidden="true">
                {notice}
              </p>
            )}
          </>
        ) : (
          <>
            <div class="breath-phase-line">
              <span class="breath-phase">{paused ? 'En pausa' : PHASE_TEXT[view.type]}</span>
              {!paused && <span class="num breath-phase-sec">{view.phaseSecondsLeft} s</span>}
            </div>
            <div
              class="breath-phase-bar"
              role="progressbar"
              aria-label="Avance de fase"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={view.phaseProgressPct}
            >
              <div class="breath-phase-bar-fill" ref={run.phaseBarRef} />
            </div>
            {airwayHintText && !paused && <span class="breath-hint">{airwayHintText}</span>}
            <span class="num breath-time">{mmss(view.secondsLeft)}</span>
          </>
        )}
      </div>

      {/* Solo transiciones discretas: nunca contadores por segundo para no saturar TalkBack/VoiceOver. */}
      <p class="sr" role="status">
        {statusText}
      </p>

      {/* Dentro del botón de pantalla completa no se lee: aquí sí. Entra tras montar para que se anuncie. */}
      <p class="sr" role="status">
        {counting && view.count < COUNTDOWN_MS / 1000 ? notice : null}
      </p>

      {run.audioBlocked && (
        <button type="button" class="chip breath-audio-retry" onClick={run.retryAudio}>
          Audio bloqueado — toca para activar
        </button>
      )}

      {run.voiceMode !== 'no' && run.voiceMissing && <p class="muted breath-voice-note">{VOICE_MISSING_NOTE}</p>}

      {controls && (
        <div class="breath-dock" role="group" aria-label="Controles de la sesión">
          <div class="breath-dock-primary">
            {!counting &&
              (paused ? (
                <button type="button" class="btn primary" onClick={run.resume}>
                  Continuar
                </button>
              ) : (
                <button type="button" class="btn primary" onClick={run.pause}>
                  Pausa
                </button>
              ))}
            {!counting && (
              <button type="button" class="btn" aria-pressed={run.soundOn} onClick={run.toggleSound}>
                {run.soundOn ? 'Silenciar sonido' : 'Activar sonido'}
              </button>
            )}
            <button type="button" class="btn" onClick={run.stop}>
              Terminar
            </button>
          </div>

          {!counting && (
            <div class="breath-dock-secondary">
              <button
                type="button"
                class="btn breath-dock-sm"
                disabled={!run.canTempo(-1)}
                onClick={() => run.adjustTempo(-1)}
              >
                Más rápido (−0.5 s)
              </button>
              <button
                type="button"
                class="btn breath-dock-sm"
                disabled={!run.canTempo(1)}
                onClick={() => run.adjustTempo(1)}
              >
                Más lento (+0.5 s)
              </button>
              {maxMin === undefined && (
                <button type="button" class="btn breath-dock-sm" disabled={!run.canExtend()} onClick={run.extend}>
                  +2 min
                </button>
              )}
              {run.soundOn && (
                <div class="breath-dock-sounds" role="group" aria-label="Cambiar sonido">
                  {ACTIVE_SOUNDSCAPES.map((id) => (
                    <button
                      key={id}
                      type="button"
                      class={run.soundscape === id ? 'chip on' : 'chip'}
                      aria-pressed={run.soundscape === id}
                      onClick={() => run.setSoundscape(id)}
                    >
                      {SOUNDSCAPE_LABEL[id]}
                    </button>
                  ))}
                </div>
              )}
              <div class="breath-dock-sounds" role="group" aria-label="Voz de la sesión">
                <span class="breath-dock-label" aria-hidden="true">
                  Voz
                </span>
                {VOICE_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    class={run.voiceMode === m ? 'chip on' : 'chip'}
                    aria-pressed={run.voiceMode === m}
                    aria-label={VOICE_LABEL[m]}
                    onClick={() => run.setVoice(m)}
                  >
                    {m === 'toda' ? 'Toda' : VOICE_LABEL[m]}
                  </button>
                ))}
              </div>
              {run.tempo !== 0 && (
                <p class="muted breath-tempo">
                  Ritmo {run.tempo > 0 ? '+' : '−'}
                  {Math.abs(run.tempo) / 1000} s por fase
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
