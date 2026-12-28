import { useEffect, useRef } from 'preact/hooks';
import { INTENSE, type IntenseId } from '../../shared/breath/intense';
import type { IntenseState } from '../../shared/breath/intense-session';
import { PHASE_TEXT } from './BreathSessionView';
import type { useIntenseRun } from './use-intense-run';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

type StepText = { title: string; hint: string; /** Una vez por paso, para el lector de pantalla. */ spoken: string };

function stepText(id: IntenseId, st: IntenseState, inhaleCue: boolean): StepText {
  const phase = st.phase ? PHASE_TEXT[st.phase.type] : '';
  if (inhaleCue) return { title: 'Inhala cómodo', hint: 'Sin llenar al máximo', spoken: 'Inhala cómodo' };
  switch (st.step.kind) {
    case 'respirar': {
      const times = id === 'conectada' ? 75 : 30;
      return id === 'kapalabhati'
        ? { title: 'Exhala corto', hint: `${st.breath} de ${times}`, spoken: 'Exhala corto, una vez por segundo' }
        : { title: phase, hint: `Respiración ${st.breath} de ${times}`, spoken: 'Respira sin pausas' };
    }
    case 'retener': {
      const title = st.step.lungs === 'vacio' ? 'Sin aire' : 'Sostén';
      return { title, hint: 'Respira en cuanto lo necesites', spoken: `${title}. Respira en cuanto lo necesites` };
    }
    case 'recuperar':
      return { title: phase, hint: 'Un respiro completo', spoken: phase };
    case 'normal': {
      const hint = st.last
        ? 'Quédate donde estás'
        : id === 'apnea'
          ? 'No respires de más para aguantar'
          : 'Deja que el aire vaya solo';
      return { title: 'Respira normal', hint, spoken: `Respira normal. ${hint}` };
    }
  }
}

function roundText(id: IntenseId, st: IntenseState): string {
  const { round, rounds } = st.step;
  if (round === 0 || rounds === 1) return '';
  return `${id === 'apnea' ? 'Retención' : 'Ronda'} ${round} de ${rounds}`;
}

/** «Parar» arriba y «Respirar ya» abajo, a todo lo ancho: no se confunden con los ojos cerrados. */
export function IntenseSessionView({ run, id }: { run: ReturnType<typeof useIntenseRun>; id: IntenseId }) {
  const { state: st } = run;
  const running = run.stage === 'running' && st !== null;
  const text = running ? stepText(id, st, run.inhaleCue) : null;
  const round = running ? roundText(id, st) : '';

  // «Respirar ya» aparece y desaparece: el foco no debe quedarse sin sitio.
  const stopRef = useRef<HTMLButtonElement>(null);
  const canRelease = running && st.canRelease;
  useEffect(() => {
    if (!canRelease) stopRef.current?.focus();
  }, [canRelease]);

  return (
    <main class="breath-run intense-run">
      <div class="intense-top">
        <span class="breath-pattern-pill">{INTENSE[id].label}</span>
        <button type="button" class="btn" ref={stopRef} onClick={run.stop}>
          Parar
        </button>
      </div>

      <div class="intense-body">
        <span class="breath-cycle num">{round}</span>
        <div class="breath-orb" aria-hidden="true">
          <div class="breath-circle" ref={run.circleRef} />
        </div>
        {running && text ? (
          <>
            <span class="breath-phase">{text.title}</span>
            <span class="breath-hint">{text.hint}</span>
            <span class="num breath-time">{mmss(Math.ceil(st.stepRemainingMs / 1000))}</span>
          </>
        ) : (
          <>
            <span class="breath-phase">Prepárate</span>
            <span class="num breath-count">{run.count}</span>
          </>
        )}
      </div>

      <p class="sr" role="status">
        {text ? `${round ? `${round}. ` : ''}${text.spoken}` : 'Prepárate'}
      </p>

      {run.audioBlocked && (
        <button type="button" class="chip breath-audio-retry" onClick={run.retryAudio}>
          Audio bloqueado — toca para activar
        </button>
      )}

      <div class="intense-release">
        {canRelease && (
          <button type="button" class="btn primary" onClick={run.release}>
            Respirar ya
          </button>
        )}
      </div>
    </main>
  );
}
