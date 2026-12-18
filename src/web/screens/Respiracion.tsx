import { useEffect, useRef, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import {
  PATTERNS, PRACTICE_DURATIONS, PRACTICE_PATTERNS, PHASE_LABEL,
  patternCycleSeconds, phaseAt, type PracticePattern,
} from '../../shared/practice';
import { IconBack } from '../components/Icons';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Respiración y descanso con práctica propia: círculo animado con CSS (respeta
 * `prefers-reduced-motion`), guía por fases, temporizador y guardado offline de la sesión.
 * Sin audio ni clips de terceros.
 */
export function Respiracion() {
  const [pattern, setPattern] = useState<PracticePattern>('caja');
  const [minutes, setMinutes] = useState<number>(1);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [vibrate, setVibrate] = useState(false);
  const [msg, setMsg] = useState('');
  const [scale, setScale] = useState(0.85);
  const lastPhase = useRef(-1);

  const total = minutes * 60;
  const { phase, index, remaining } = phaseAt(pattern, elapsed % patternCycleSeconds(pattern));
  const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;

  // Reloj de un segundo mientras corre la sesión.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  // El círculo crece al inhalar, se contrae al exhalar y se sostiene al sostener.
  useEffect(() => {
    if (!running) return;
    if (phase.kind === 'inhala') setScale(1.08);
    else if (phase.kind === 'exhala') setScale(0.85);
  }, [phase.kind, running]);

  // Vibración suave al cambiar de fase (opcional, solo Android con permiso del sistema).
  useEffect(() => {
    if (!running) { lastPhase.current = -1; return; }
    if (index !== lastPhase.current) {
      lastPhase.current = index;
      if (vibrate && canVibrate) navigator.vibrate(50);
    }
  }, [index, running, vibrate, canVibrate]);

  async function persistSession(mins: number) {
    await save('practice_log', {
      id: newId(), local_date: todayLocal(), kind: 'respiracion', pattern,
      minutes: mins, logged_at: new Date().toISOString(),
    });
    await syncNow().catch(() => undefined);
  }

  // Al completar el tiempo: detener, guardar y celebrar.
  useEffect(() => {
    if (!running || elapsed < total) return;
    setRunning(false);
    setScale(0.85);
    void persistSession(minutes).then(() => {
      setMsg(`Sesión de ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} registrada. ¡Bien hecho!`);
    });
    setElapsed(0);
  }, [elapsed, running, total]);

  function stopEarly() {
    setRunning(false);
    setScale(0.85);
    const mins = Math.round((elapsed / 60) * 10) / 10;
    if (elapsed >= 30) {
      void persistSession(Math.max(0.5, mins)).then(() => {
        setMsg(`Sesión corta de ${mins} ${mins === 1 ? 'minuto' : 'minutos'} registrada.`);
      });
    } else {
      setMsg('');
    }
    setElapsed(0);
  }

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a class="back-btn" href="/" aria-label="Volver" onClick={(e) => { e.preventDefault(); navigateBack('/'); }}>
          <IconBack size={20} />
        </a>
        <div class="subbar-title"><h1>Respiración</h1></div>
      </header>

      <section class="card" aria-label="Patrón de respiración">
        <h2>¿Cómo respiramos?</h2>
        <div class="chips" role="group" aria-label="Patrón de respiración">
          {PRACTICE_PATTERNS.map((p) => (
            <button key={p} type="button" class={pattern === p ? 'chip on' : 'chip'} aria-pressed={pattern === p}
              disabled={running} onClick={() => setPattern(p)}>
              {PATTERNS[p].label}
            </button>
          ))}
        </div>
        <p class="muted">{PATTERNS[pattern].description}</p>
      </section>

      {!running && (
        <section class="card" aria-label="Duración de la sesión">
          <h2>¿Cuánto tiempo?</h2>
          <div class="chips" role="group" aria-label="Minutos de la sesión">
            {PRACTICE_DURATIONS.map((m) => (
              <button key={m} type="button" class={minutes === m ? 'chip on' : 'chip'} aria-pressed={minutes === m}
                onClick={() => setMinutes(m)}>
                {m} min
              </button>
            ))}
          </div>
          {canVibrate && (
            <label class="breath-vibrate">
              <input type="checkbox" checked={vibrate} onChange={(e) => setVibrate((e.target as HTMLInputElement).checked)} />
              Vibrar al cambiar de fase
            </label>
          )}
        </section>
      )}

      <section class="card breath-stage" aria-label="Guía de respiración">
        <div class="breath-circle" aria-hidden="true"
          style={{ transform: `scale(${running ? scale : 0.85})`, transitionDuration: `${running ? phase.seconds : 0}s` }}>
          <span class="breath-phase">{running ? PHASE_LABEL[phase.kind] : elapsed > 0 ? 'En pausa' : 'Lista para empezar'}</span>
          <span class="num breath-time">{running || elapsed > 0 ? mmss(total - elapsed) : mmss(total)}</span>
        </div>
        <p class="sr" role="status">{running ? PHASE_LABEL[phase.kind] : ''}</p>
        <div class="row breath-actions">
          {!running ? (
            <button type="button" class="btn primary full" onClick={() => { setMsg(''); setRunning(true); }}>
              {elapsed > 0 ? 'Continuar' : 'Empezar'}
            </button>
          ) : (
            <>
              <button type="button" class="btn" onClick={() => setRunning(false)}>Pausa</button>
              <button type="button" class="btn" onClick={stopEarly}>Terminar</button>
            </>
          )}
        </div>
        {msg && <p class="status-ok" role="status">{msg}</p>}
        <p class="muted breath-tip">Si te mareas, vuelve a tu respiración normal. Esto acompaña tu descanso; no sustituye atención médica.</p>
      </section>
    </main>
  );
}
