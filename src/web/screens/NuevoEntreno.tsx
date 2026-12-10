import { useEffect, useState } from 'preact/hooks';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { apiJson } from '../api';
import { newId } from '../../shared/ids';
import { RpeSlider } from '../components/RpeSlider';
import { todayLocal } from '../today';

type Kind = 'rapida' | 'series' | 'gym';
type SwimSet = { reps: string; distance_m: string; stroke: string; block: string; send_off: string; equipment: string[] };
type GymSet = { exercise_id: string; name: string; reps: string; weight_kg: string; rir: string };
type Exercise = { id: string; name: string; muscle_groups: string[] };

const STROKES = ['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'];
const BLOCKS = ['calentamiento', 'tecnica', 'principal', 'afloje'];
const EQUIPMENT = ['aletas', 'paletas', 'pull_buoy', 'snorkel'];

export const totalDistance = (sets: { reps: number; distance_m: number }[]) =>
  sets.reduce((s, x) => s + (x.reps || 0) * (x.distance_m || 0), 0);

const n = (v: string) => (v.trim() === '' ? null : Number(v));
const emptySet = (): SwimSet => ({ reps: '', distance_m: '', stroke: 'crol', block: 'principal', send_off: '', equipment: [] });

/** "2:10" o "130" → segundos. */
function seconds(v: string): number | null {
  if (!v.trim()) return null;
  const [m, s] = v.split(':');
  return s === undefined ? Number(m) : Number(m) * 60 + Number(s);
}

export function NuevoEntreno({ onDone = () => {} }: { onDone?: () => void }) {
  const [kind, setKind] = useState<Kind>('rapida');
  const [f, setF] = useState({ duration: '', moving: '', distance: '', hr: '', swolf: '', kcal: '', stroke: 'crol', notes: '' });
  const [rpe, setRpe] = useState(5);
  const [sets, setSets] = useState<SwimSet[]>([emptySet()]);
  const [gym, setGym] = useState<GymSet[]>([]);
  const [exQ, setExQ] = useState('');
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (kind !== 'gym') return;
    apiJson<Exercise[]>(`/api/exercises?q=${encodeURIComponent(exQ)}`).then(setExercises).catch(() => setExercises([]));
  }, [kind, exQ]);

  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const setsDistance = totalDistance(sets.map((s) => ({ reps: Number(s.reps), distance_m: Number(s.distance_m) })));
  const updSet = (i: number, patch: Partial<SwimSet>) => setSets(sets.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const updGym = (i: number, patch: Partial<GymSet>) => setGym(gym.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  async function submit(e: Event) {
    e.preventDefault(); setError('');
    const duration = n(f.duration);
    if (!duration || duration <= 0) { setError('Escribe cuántos minutos duró el entreno.'); return; }
    const id = newId();
    const swim = kind !== 'gym';
    const distance = kind === 'series' ? (setsDistance || null) : n(f.distance);
    await save('workout', {
      id, local_date: todayLocal(), started_at: null, kind: swim ? 'swim' : 'gym',
      stroke: swim ? f.stroke : null, duration_min: duration, moving_min: swim ? n(f.moving) : null,
      distance_m: swim ? distance : null, avg_hr: n(f.hr), swolf: swim ? n(f.swolf) : null,
      kcal_device: n(f.kcal), rpe, notes: f.notes || null, source: 'manual',
    });
    if (kind === 'series') {
      let ord = 0;
      for (const s of sets) {
        if (!Number(s.reps) || !Number(s.distance_m)) continue;
        await save('swim_set', {
          id: newId(), workout_id: id, ord: ++ord, block: s.block, reps: Number(s.reps), distance_m: Number(s.distance_m),
          stroke: s.stroke, send_off_s: seconds(s.send_off), equipment: s.equipment.length ? JSON.stringify(s.equipment) : null,
        });
      }
    }
    if (kind === 'gym') {
      let ord = 0;
      for (const g of gym) {
        await save('gym_set', { id: newId(), workout_id: id, ord: ++ord, exercise_id: g.exercise_id, reps: n(g.reps), weight_kg: n(g.weight_kg), rir: n(g.rir) });
      }
    }
    await syncNow().catch(() => undefined);
    onDone();
  }

  return (
    <main>
      <h1>Nuevo entreno</h1>
      <div class="tabs" role="tablist">
        {([['rapida', 'Natación'], ['series', 'Series'], ['gym', 'Gimnasio']] as [Kind, string][]).map(([k, l]) => (
          <button type="button" role="tab" aria-selected={kind === k} class={kind === k ? 'tab on' : 'tab'} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>
      <form onSubmit={submit}>
        <div class="grid2">
          <div><label for="dur">Duración (min)</label><input id="dur" type="number" inputMode="numeric" value={f.duration} onInput={set('duration')} /></div>
          {kind !== 'gym' && <div><label for="mov">Tiempo nadando (min)</label><input id="mov" type="number" inputMode="numeric" value={f.moving} onInput={set('moving')} /></div>}
        </div>
        {kind === 'rapida' && (
          <>
            <p class="muted">Copia los datos del resumen de tu reloj.</p>
            <div class="grid2">
              <div><label for="dist">Distancia (m)</label><input id="dist" type="number" inputMode="numeric" value={f.distance} onInput={set('distance')} /></div>
              <div><label for="swolf">SWOLF</label><input id="swolf" type="number" inputMode="numeric" value={f.swolf} onInput={set('swolf')} /></div>
              <div><label for="hr">FC media</label><input id="hr" type="number" inputMode="numeric" value={f.hr} onInput={set('hr')} /></div>
              <div><label for="kcal">Kcal del reloj</label><input id="kcal" type="number" inputMode="numeric" value={f.kcal} onInput={set('kcal')} /></div>
            </div>
          </>
        )}
        {kind !== 'gym' && (
          <><label for="stroke">Estilo principal</label>
            <select id="stroke" value={f.stroke} onChange={set('stroke')}>{STROKES.map((s) => <option value={s}>{s}</option>)}</select></>
        )}
        {kind === 'series' && (
          <section aria-label="Series">
            {sets.map((s, i) => (
              <fieldset class="set">
                <legend>Serie {i + 1}</legend>
                <div class="grid3">
                  <div><label for={`r${i}`}>Reps</label>
                    <input id={`r${i}`} aria-label={`Repeticiones serie ${i + 1}`} type="number" inputMode="numeric" value={s.reps} onInput={(e) => updSet(i, { reps: (e.target as HTMLInputElement).value })} /></div>
                  <div><label for={`d${i}`}>Metros</label>
                    <input id={`d${i}`} aria-label={`Metros serie ${i + 1}`} type="number" inputMode="numeric" value={s.distance_m} onInput={(e) => updSet(i, { distance_m: (e.target as HTMLInputElement).value })} /></div>
                  <div><label for={`so${i}`}>Salida</label>
                    <input id={`so${i}`} aria-label={`Salida serie ${i + 1}`} placeholder="2:10" value={s.send_off} onInput={(e) => updSet(i, { send_off: (e.target as HTMLInputElement).value })} /></div>
                </div>
                <div class="grid2">
                  <select aria-label={`Bloque serie ${i + 1}`} value={s.block} onChange={(e) => updSet(i, { block: (e.target as HTMLSelectElement).value })}>{BLOCKS.map((b) => <option value={b}>{b}</option>)}</select>
                  <select aria-label={`Estilo serie ${i + 1}`} value={s.stroke} onChange={(e) => updSet(i, { stroke: (e.target as HTMLSelectElement).value })}>{STROKES.map((x) => <option value={x}>{x}</option>)}</select>
                </div>
                <div class="choices">{EQUIPMENT.map((eq) => (
                  <label><input type="checkbox" checked={s.equipment.includes(eq)} onChange={(e) => updSet(i, {
                    equipment: (e.target as HTMLInputElement).checked ? [...s.equipment, eq] : s.equipment.filter((x) => x !== eq) })} />{eq.replace('_', ' ')}</label>
                ))}</div>
              </fieldset>
            ))}
            <p><button type="button" class="btn" onClick={() => setSets([...sets, emptySet()])}>Agregar serie</button></p>
            <p class="total">Total: <span class="num">{setsDistance} m</span></p>
          </section>
        )}
        {kind === 'gym' && (
          <section aria-label="Ejercicios">
            <label for="exq">Buscar ejercicio</label>
            <input id="exq" value={exQ} onInput={(e) => setExQ((e.target as HTMLInputElement).value)} placeholder="press, remo, sentadilla…" />
            <div class="chips">{exercises.slice(0, 12).map((x) => (
              <button type="button" class="chip" onClick={() => setGym([...gym, { exercise_id: x.id, name: x.name, reps: '', weight_kg: '', rir: '' }])}>{x.name}</button>
            ))}</div>
            {gym.map((g, i) => (
              <fieldset class="set">
                <legend>{g.name}</legend>
                <div class="grid3">
                  <input aria-label={`Reps ${g.name} ${i + 1}`} placeholder="reps" type="number" inputMode="numeric" value={g.reps} onInput={(e) => updGym(i, { reps: (e.target as HTMLInputElement).value })} />
                  <input aria-label={`Kg ${g.name} ${i + 1}`} placeholder="kg" type="number" inputMode="decimal" value={g.weight_kg} onInput={(e) => updGym(i, { weight_kg: (e.target as HTMLInputElement).value })} />
                  <input aria-label={`RIR ${g.name} ${i + 1}`} placeholder="RIR" type="number" inputMode="numeric" value={g.rir} onInput={(e) => updGym(i, { rir: (e.target as HTMLInputElement).value })} />
                </div>
                <button type="button" class="link" onClick={() => setGym([...gym.slice(0, i + 1), { ...g, reps: '', rir: '' }, ...gym.slice(i + 1)])}>Otra serie</button>
              </fieldset>
            ))}
          </section>
        )}
        <RpeSlider value={rpe} onChange={setRpe} />
        <label for="notes">Notas</label>
        <textarea id="notes" rows={2} value={f.notes} onInput={set('notes')} placeholder="hombro derecho tenso, buena técnica…" />
        {error && <p class="error" role="alert">{error}</p>}
        <p><button class="btn primary">Guardar entreno</button></p>
      </form>
    </main>
  );
}
