import { useEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import type { SuggestedSwimBlock, SuggestedWorkout } from '../../shared/workout-templates';
import { EffortPicker } from '../components/EffortPicker';
import { queryDate, todayLocal } from '../today';
import { loadSoundMode, playDone, playGo } from '../workout-audio';

export type SwimDraft = { date?: string; suggestionId?: string | null; workout: SuggestedWorkout };

type State = {
  block: number;
  /** Repeticiones ya terminadas de cada bloque. */
  done: number[];
  /** `ready`: en la pared; `swim`: nadando; `rest`: descanso hasta la salida. */
  phase: 'ready' | 'swim' | 'rest' | 'summary';
  /** Instante en que termina la cuenta atrás (salida o descanso), o empezó la repetición. */
  clockAtMs: number | null;
  startedAtMs: number | null;
};

const BLOCK_LABEL: Record<string, string> = { calentamiento: 'Calentamiento', tecnica: 'Técnica', principal: 'Principal', afloje: 'Afloje' };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const storageKey = (d: SwimDraft) => `brazada.pool:${d.date ?? ''}:${d.workout.template_id ?? d.workout.title}`;

function restore(d: SwimDraft): State {
  const fresh: State = { block: 0, done: d.workout.swim_blocks!.map(() => 0), phase: 'ready', clockAtMs: null, startedAtMs: null };
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(d)) ?? 'null') as State | null;
    return saved && saved.done?.length === fresh.done.length ? saved : fresh;
  } catch {
    return fresh;
  }
}

/** Modo piscina: alto contraste y cifras gigantes para leer desde el agua, con reloj de salida. */
export function ReproductorPiscina({ draft, onDone }: { draft: SwimDraft; onDone: () => void }) {
  const blocks = draft.workout.swim_blocks as SuggestedSwimBlock[];
  const [s, setS] = useState<State>(() => restore(draft));
  const [now, setNow] = useState(() => Date.now());
  const [durationMin, setDurationMin] = useState('');
  const [rpe, setRpe] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const finished = useRef(false);

  const b = blocks[s.block];
  const done = s.done[s.block];

  useEffect(() => {
    if (finished.current) return;
    try { sessionStorage.setItem(storageKey(draft), JSON.stringify(s)); } catch { /* sin almacenamiento */ }
  }, [s]);

  useEffect(() => {
    if (s.phase === 'summary') return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [s.phase]);

  useEffect(() => {
    if (s.phase === 'summary') return;
    let sentinel: { release(): Promise<void> } | null = null;
    let active = true;
    const acquire = async () => {
      try {
        const lock = await (navigator as any).wakeLock?.request('screen');
        if (active) sentinel = lock ?? null; else await lock?.release();
      } catch { /* sin wake lock */ }
    };
    const onVis = () => { if (document.visibilityState === 'visible') void acquire(); };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release().catch(() => undefined);
    };
  }, [s.phase === 'summary']);

  function toSummary(state: State) {
    if (state.startedAtMs != null) setDurationMin(String(Math.max(1, Math.round((Date.now() - state.startedAtMs) / 60_000))));
    setS({ ...state, phase: 'summary', clockAtMs: null });
    playDone(loadSoundMode());
  }

  /** Cierra el bloque con `reps` hechas y pasa al siguiente (o al resumen). */
  function closeBlock(reps: number, state: State = s) {
    const counts = state.done.map((v, i) => (i === state.block ? reps : v));
    if (state.block >= blocks.length - 1) return toSummary({ ...state, done: counts });
    setS({ ...state, done: counts, block: state.block + 1, phase: 'ready', clockAtMs: null });
  }

  /** Sale de la pared: con reloj de salida cuenta atrás hasta la siguiente; sin él, cronometra la repetición. */
  function go(state: State = s, at = Date.now()) {
    const sendOff = blocks[state.block].send_off_s;
    setNow(Date.now());
    setS({ ...state, phase: 'swim', clockAtMs: sendOff ? at + sendOff * 1000 : at, startedAtMs: state.startedAtMs ?? at });
    playGo(loadSoundMode());
  }

  function arrive() {
    const reps = done + 1;
    if (reps >= b.reps) return closeBlock(reps);
    const counts = s.done.map((v, i) => (i === s.block ? reps : v));
    if (b.rest_s) setS({ ...s, done: counts, phase: 'rest', clockAtMs: Date.now() + b.rest_s * 1000 });
    else setS({ ...s, done: counts, phase: 'ready', clockAtMs: null });
  }

  // Al llegar a cero: siguiente salida (se encadena desde la anterior para no acumular retraso).
  useEffect(() => {
    if (s.clockAtMs == null || now < s.clockAtMs) return;
    if (s.phase === 'rest') go();
    else if (s.phase === 'swim' && b.send_off_s) {
      // Si la pantalla durmió varios ciclos, se cuentan las salidas perdidas de una vez (un solo pitido, no una ráfaga).
      const period = b.send_off_s * 1000;
      const missed = Math.floor((now - s.clockAtMs) / period);
      const reps = Math.min(b.reps, done + 1 + missed);
      if (reps >= b.reps) closeBlock(reps);
      else go({ ...s, done: s.done.map((v, i) => (i === s.block ? reps : v)) }, s.clockAtMs + missed * period);
    }
  }, [now]);

  async function submit() {
    setError('');
    const dur = Number(durationMin);
    if (!Number.isFinite(dur) || dur <= 0) return setError('Escribe cuántos minutos nadaste.');
    if (rpe == null) return setError('Elige qué tan duro fue.');
    setBusy(true);
    try {
      const id = newId();
      const swum = blocks.map((block, i) => ({ block, reps: s.done[i] })).filter((x) => x.reps > 0);
      const total = swum.reduce((m, x) => m + x.reps * x.block.distance_m, 0);
      const main = swum.find((x) => x.block.block === 'principal') ?? swum[0];
      await save('workout', {
        id, local_date: draft.date ?? queryDate() ?? todayLocal(), started_at: null, kind: 'swim', activity: 'natacion',
        stroke: main?.block.stroke ?? null, duration_min: dur, moving_min: null, distance_m: total || null,
        avg_hr: null, swolf: null, kcal_device: null, rpe, notes: null, source: 'manual',
      });
      let ord = 0;
      for (const { block, reps } of swum) {
        await save('swim_set', {
          id: newId(), workout_id: id, ord: ++ord, block: block.block, reps, distance_m: block.distance_m,
          stroke: block.stroke, rest_s: block.rest_s, send_off_s: block.send_off_s,
          equipment: block.equipment.length ? JSON.stringify(block.equipment) : null,
        });
      }
      finished.current = true;
      try { sessionStorage.removeItem(storageKey(draft)); } catch { /* sin almacenamiento */ }
      await localDb.meta.delete('workout_draft');
      await syncNow().catch(() => undefined);
      onDone();
    } catch {
      setError('No se pudo guardar el entreno. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (s.phase === 'summary') {
    const meters = blocks.reduce((m, block, i) => m + s.done[i] * block.distance_m, 0);
    return (
      <main>
        <header class="top"><h1>Entreno terminado</h1></header>
        <section class="card">
          <p><strong class="num">{meters} m</strong> nadados</p>
          <label>Minutos totales
            <input type="number" inputMode="numeric" min="1" value={durationMin} onInput={(e) => setDurationMin((e.target as HTMLInputElement).value)} />
          </label>
          <EffortPicker value={rpe} onChange={setRpe} />
          {error && <p class="error" role="alert">{error}</p>}
          <button type="button" class="btn primary full" disabled={busy} onClick={() => void submit()}>Guardar entreno</button>
        </section>
      </main>
    );
  }

  const elapsed = s.clockAtMs == null ? null
    : s.phase === 'swim' && !b.send_off_s ? (now - s.clockAtMs) / 1000 : Math.max(0, Math.ceil((s.clockAtMs - now) / 1000));
  const caption = s.phase === 'rest' ? 'Descanso' : s.phase === 'ready' ? 'En la pared' : b.send_off_s ? 'Próxima salida' : 'Nadando';

  return (
    <main class="pool">
      <header class="pool-head">
        <button type="button" class="pool-link" onClick={onDone}>Salir</button>
        <span>Bloque {s.block + 1}/{blocks.length} · {BLOCK_LABEL[b.block] ?? b.block}</span>
        <button type="button" class="pool-link" onClick={() => toSummary(s)}>Terminar</button>
      </header>
      <p class="pool-set">{b.reps} × {b.distance_m} {b.stroke}</p>
      {b.notes && <p class="pool-note">{b.notes}</p>}
      <p class="pool-clock" role="timer" aria-label={caption}>{elapsed == null ? mmss(b.send_off_s ?? 0) : mmss(elapsed)}</p>
      <p class="pool-note">{caption} · Rep {Math.min(done + 1, b.reps)}/{b.reps}</p>
      {s.phase === 'ready' && <button type="button" class="pool-btn" onClick={() => go()}>Salir a nadar</button>}
      {s.phase === 'swim' && !b.send_off_s && <button type="button" class="pool-btn" onClick={arrive}>Llegué</button>}
      {s.phase === 'rest' && <button type="button" class="pool-btn" onClick={() => go()}>Saltar descanso</button>}
      <button type="button" class="pool-btn ghost" onClick={() => closeBlock(b.reps)}>Bloque listo ✓</button>
    </main>
  );
}
