/**
 * Motor de respiración: función pura del tiempo activo + sesión con reloj inyectable.
 * Nada de setInterval acumulativo: el estado sale siempre de `now - inicio` (sin deriva),
 * y la pausa suma solo el tiempo en marcha.
 */
import { isValidPhases, type Phase } from './phases';

export type EngineState = {
  phaseIdx: number;
  phase: Phase;
  /** Avance lineal dentro de la fase, 0..1. */
  phaseProgress: number;
  /** Llenado del pulmón, 0 (vacío) .. 1 (lleno). Curva coseno; la doble inhalación es una sola subida. */
  level: number;
  /** Ciclo en curso, desde 0. */
  cycle: number;
  /** Tiempo activo transcurrido (limitado al total). */
  elapsedMs: number;
  remainingMs: number;
  /** Avance total de la sesión, 0..1 (anillo perimetral). */
  progress: number;
  done: boolean;
};

const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);

export function cycleMs(phases: Phase[]): number {
  return phases.reduce((s, p) => s + p.ms, 0);
}

/** Ciclos completos que más se acercan a la duración pedida (mínimo 1), para cerrar sin cortes. */
export function plannedCycles(phases: Phase[], totalMs: number): number {
  return Math.max(1, Math.round(totalMs / cycleMs(phases)));
}

/** Nivel de pulmón dentro de un ciclo (`t` en ms, 0 <= t < cycleMs). */
function levelInCycle(phases: Phase[], t: number): number {
  let start = 0;
  let exhaled = false; // ¿ya pasó la exhalación? (las retenciones heredan el nivel)
  for (let i = 0; i < phases.length; i++) {
    const p = phases[i];
    const end = start + p.ms;
    if (p.type === 'inhale') {
      // La subida incluye el sorbo extra pegado: una sola curva sobre ambos.
      const topup = phases[i + 1]?.type === 'inhale_topup' ? phases[i + 1].ms : 0;
      const riseEnd = end + topup;
      if (t < riseEnd) return ease((t - start) / (p.ms + topup));
    } else if (p.type === 'exhale') {
      if (t < end) return 1 - ease((t - start) / p.ms);
      exhaled = true;
    } else if (p.type === 'hold' && t < end) {
      return exhaled ? 0 : 1;
    }
    start = end;
  }
  return 0;
}

export function stateAt(phases: Phase[], activeMs: number, cycles?: number): EngineState {
  const length = cycleMs(phases);
  const totalMs = cycles === undefined ? Infinity : cycles * length;
  const raw = Number.isFinite(activeMs) ? Math.max(0, activeMs) : 0;
  const done = raw >= totalMs;
  const elapsed = done ? totalMs : raw;

  let cycle = Math.floor(elapsed / length);
  let t = elapsed - cycle * length;
  if (done) {
    // al terminar se queda en el final del último ciclo
    cycle = (cycles as number) - 1;
    t = length;
  }

  let idx = 0;
  let acc = 0;
  while (idx < phases.length - 1 && t >= acc + phases[idx].ms) {
    acc += phases[idx].ms;
    idx++;
  }
  const phase = phases[idx];
  const phaseProgress = Math.min(1, Math.max(0, (t - acc) / phase.ms));
  const level = done ? 0 : levelInCycle(phases, t);
  return {
    phaseIdx: idx,
    phase,
    phaseProgress,
    level,
    cycle,
    elapsedMs: elapsed,
    remainingMs: Number.isFinite(totalMs) ? totalMs - elapsed : Infinity,
    progress: Number.isFinite(totalMs) ? elapsed / totalMs : 0,
    done,
  };
}

export type Session = {
  start(): void;
  pause(): void;
  resume(): void;
  /** Añade al menos un ciclo (p. ej. «+2 min») y reabre la sesión si había terminado. */
  extend(ms: number): void;
  state(): EngineState;
  readonly running: boolean;
  readonly cycles: number;
  readonly plannedMs: number;
};

export function createSession(opts: { phases: Phase[]; totalMs: number; now?: () => number }): Session {
  const { phases } = opts;
  if (!isValidPhases(phases)) throw new RangeError('fases_invalidas');
  if (!Number.isFinite(opts.totalMs) || opts.totalMs <= 0) throw new RangeError('duracion_invalida');
  const now = opts.now ?? (() => performance.now());
  const length = cycleMs(phases);
  let cycles = plannedCycles(phases, opts.totalMs);
  let acc = 0; // ms activos acumulados antes del último arranque
  let since: number | null = null; // reloj al reanudar; null = en pausa o sin empezar
  let started = false;

  const active = () => acc + (since === null ? 0 : now() - since);

  return {
    start() {
      if (started) return;
      started = true;
      since = now();
    },
    pause() {
      if (since === null) return;
      acc += now() - since;
      since = null;
    },
    resume() {
      if (!started || since !== null) return;
      since = now();
    },
    extend(ms) {
      if (!Number.isFinite(ms) || ms <= 0) throw new RangeError('extension_invalida');
      cycles += Math.max(1, Math.round(ms / length));
    },
    state: () => stateAt(phases, active(), cycles),
    get running() {
      return since !== null;
    },
    get cycles() {
      return cycles;
    },
    get plannedMs() {
      return cycles * length;
    },
  };
}
