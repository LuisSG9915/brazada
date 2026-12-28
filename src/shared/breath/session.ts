/**
 * Reloj de la sesión sobre una lista de tramos. El estado sale siempre de `now - inicio` (sin deriva) y la
 * pausa solo suma el tiempo en marcha. Alargar o cambiar el ritmo edita lo que falta desde el final del ciclo
 * en curso: el círculo nunca salta y lo ya respirado no cambia.
 */
import { segmentMs, type ArcPart, type Segment } from './arc';
import { cycleMs, stateAt, type EngineState } from './engine';
import { applyTempo, isValidPhases, type Phase } from './phases';

/** `cycle` cuenta desde el inicio de la sesión; `partCycle`, dentro de su parte. */
export type SessionState = EngineState & {
  part: ArcPart | null;
  partCycle: number;
  partCycles: number;
  phases: Phase[];
  /** Ciclos completos y el tiempo que ocuparon. */
  doneCycles: number;
  doneMs: number;
};

export type Session = {
  start(): void;
  pause(): void;
  resume(): void;
  /** Suma ciclos (p. ej. «+2 min») a la parte principal, o al cierre si ya empezó. */
  extend(ms: number): void;
  canTempo(offsetMs: number): boolean;
  /** Ajuste sobre el ritmo original de todo lo que falta. Fuera de cotas no hace nada. */
  setTempo(offsetMs: number): void;
  state(): SessionState;
  readonly running: boolean;
  readonly plannedMs: number;
};

const validSegment = (s: Segment) => isValidPhases(s.phases) && Number.isInteger(s.cycles) && s.cycles > 0;

export function createSession(opts: { segments: Segment[]; now?: () => number }): Session {
  if (!opts.segments.length || !opts.segments.every(validSegment)) throw new RangeError('tramos_invalidos');
  const now = opts.now ?? (() => performance.now());
  let segments = opts.segments;
  let tempo = 0;
  let acc = 0; // ms activos acumulados antes del último arranque
  let since: number | null = null; // reloj al reanudar; null = en pausa o sin empezar
  let started = false;

  const active = () => acc + (since === null ? 0 : now() - since);
  const total = (list: Segment[]) => list.reduce((sum, s) => sum + segmentMs(s), 0);
  /** Hora de cierre prevista: los cambios de ritmo se ajustan a ella para que sus redondeos no se acumulen. */
  let targetMs = total(segments);

  /** Tramo en curso, dónde empezó y su estado. */
  const locate = () => {
    const ms = active();
    let i = 0;
    let startMs = 0;
    while (i < segments.length - 1 && ms >= startMs + segmentMs(segments[i])) startMs += segmentMs(segments[i++]);
    return { i, startMs, st: stateAt(segments[i].phases, ms - startMs, segments[i].cycles) };
  };

  /** La parte que absorbe los cambios de duración. */
  const flexible = (current: ArcPart | null): ArcPart | null => (current === 'entrada' ? 'principal' : current);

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
      const part = flexible(segments[locate().i].part);
      const last = segments.map((s) => s.part).lastIndexOf(part);
      const { base } = segments[last];
      const phases = applyTempo(base, tempo) ?? base;
      const added: Segment = { part, base, phases, cycles: Math.max(1, Math.round(ms / cycleMs(phases))) };
      segments = [...segments.slice(0, last + 1), added, ...segments.slice(last + 1)];
      targetMs += segmentMs(added);
    },
    canTempo(offsetMs) {
      return segments.slice(locate().i).every((s) => applyTempo(s.base, offsetMs) !== null);
    },
    setTempo(offsetMs) {
      if (!this.canTempo(offsetMs)) return;
      const { i, st } = locate();
      if (st.done) return;
      tempo = offsetMs;
      const current = segments[i];
      const head = [...segments.slice(0, i), { ...current, cycles: st.cycle + 1 }];
      const rest = [{ ...current, cycles: current.cycles - st.cycle - 1 }, ...segments.slice(i + 1)].map((s) => ({
        ...s,
        phases: applyTempo(s.base, offsetMs) ?? s.phases,
      }));
      const part = flexible(current.part);
      const flex = rest.findIndex((s) => s.part === part);
      const fixed = rest.filter((s) => s.part !== part);
      const left = targetMs - total(head) - total(fixed);
      // Si faltaba algún ciclo queda al menos uno: el ritmo que se acaba de pedir tiene que llegar a sonar.
      const min = rest.some((s) => s.part === part && s.cycles > 0) ? 1 : 0;
      const cycles = Math.max(min, Math.round(left / cycleMs(rest[flex].phases)));
      segments = [
        ...head,
        ...rest
          .map((s, k) => (k === flex ? { ...s, cycles } : s.part === part ? { ...s, cycles: 0 } : s))
          .filter((s) => s.cycles > 0),
      ];
    },
    state() {
      const { i, startMs, st } = locate();
      const { part, phases } = segments[i];
      const plannedMs = total(segments);
      const count = (list: Segment[]) => list.reduce((sum, s) => sum + s.cycles, 0);
      const before = segments.slice(0, i);
      const inSegment = st.done ? segments[i].cycles : st.cycle;
      const elapsedMs = startMs + st.elapsedMs;
      return {
        ...st,
        phases,
        part,
        cycle: count(before) + st.cycle,
        partCycle: count(before.filter((s) => s.part === part)) + st.cycle,
        partCycles: count(segments.filter((s) => s.part === part)),
        doneCycles: count(before) + inSegment,
        doneMs: startMs + inSegment * cycleMs(phases),
        elapsedMs,
        remainingMs: plannedMs - elapsedMs,
        progress: elapsedMs / plannedMs,
      };
    },
    get running() {
      return since !== null;
    },
    get plannedMs() {
      return total(segments);
    },
  };
}
