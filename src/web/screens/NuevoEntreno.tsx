import { useEffect, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { apiJson } from '../api';
import { newId } from '../../shared/ids';
import { EffortPicker } from '../components/EffortPicker';
import { ExerciseImages } from '../components/ExerciseImages';
import { queryDate, todayLocal } from '../today';

type Kind = 'rapida' | 'series' | 'gym';
type SwimSet = { reps: string; laps: string; stroke: string; rest_s: number | null; block: string; send_off: string; equipment: string[] };
type Exercise = { id: string; name: string; muscle_groups: string[]; place?: string | null; images?: string[] };
type GymSet = { exercise_id: string; name: string; images: string[]; reps: string; weight_kg: string; rir: string };

const STROKES = ['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'];
const BLOCKS = ['calentamiento', 'tecnica', 'principal', 'afloje'];
const EQUIPMENT = ['aletas', 'paletas', 'pull_buoy', 'snorkel'];
const RESTS = [10, 15, 20, 30, 60];
const PLACES: [string, string][] = [['', 'Todos'], ['casa', 'Casa'], ['ligas', 'Ligas'], ['mancuernas', 'Mancuernas'], ['kettlebell', 'Kettlebell'], ['pelota', 'Pelota'], ['gimnasio', 'Gimnasio']];
/** Series comunes en metros: [reps, metros por repetición]. */
const PRESETS: [number, number][] = [[8, 25], [4, 50], [8, 50], [6, 100], [10, 100], [4, 200]];

export const seriesMeters = (reps: number, laps: number, pool: number) => (reps || 0) * (laps || 0) * pool;
export const totalDistance = (sets: { reps: number; distance_m: number }[]) =>
  sets.reduce((s, x) => s + (x.reps || 0) * (x.distance_m || 0), 0);

const n = (v: string) => (v.trim() === '' ? null : Number(v));
const emptySet = (reps = '', laps = ''): SwimSet => ({ reps, laps, stroke: 'crol', rest_s: null, block: 'principal', send_off: '', equipment: [] });
const restLabel = (s: number) => (s >= 60 ? `${s / 60} min` : `${s} s`);

/** "2:10" o "130" → segundos. */
function seconds(v: string): number | null {
  if (!v.trim()) return null;
  const [m, s] = v.split(':');
  return s === undefined ? Number(m) : Number(m) * 60 + Number(s);
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function searchLocalExercises(q: string, place: string): Promise<Exercise[]> {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const rows = (await localDb.exercises.toArray()) as unknown as Exercise[];
  return rows
    .filter((r) => (!place || r.place === place) && words.every((w) => fold(r.name).includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export function NuevoEntreno({ onDone = () => {} }: { onDone?: () => void }) {
  const [kind, setKind] = useState<Kind>('rapida');
  const [pool, setPool] = useState(25);
  const [f, setF] = useState({ duration: '', moving: '', laps: '', meters: '', hr: '', swolf: '', kcal: '', stroke: 'crol', notes: '' });
  const [rpe, setRpe] = useState<number | null>(null);
  const [sets, setSets] = useState<SwimSet[]>([]);
  const [gym, setGym] = useState<GymSet[]>([]);
  const [exQ, setExQ] = useState('');
  const [place, setPlace] = useState('');
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [exOffline, setExOffline] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void localDb.table('profile').get('profile').then((p) => { if (p?.pool_length_m) setPool(Number(p.pool_length_m)); });
  }, []);
  useEffect(() => {
    if (kind !== 'gym') return;
    let active = true;
    apiJson<Exercise[]>(`/api/exercises?q=${encodeURIComponent(exQ)}${place ? `&place=${place}` : ''}`)
      .then(async (list) => {
        if (list.length) await localDb.exercises.bulkPut(list.map((x) => ({ ...x })));
        if (active) { setExercises(list); setExOffline(false); }
      })
      .catch(async () => {
        const local = await searchLocalExercises(exQ, place);
        if (active) { setExercises(local); setExOffline(true); }
      });
    return () => { active = false; };
  }, [kind, exQ, place]);

  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const setLaps = (v: string) => setF({ ...f, laps: v, meters: v.trim() === '' ? '' : String(Number(v) * pool) });
  const setMeters = (v: string) => setF({ ...f, meters: v, laps: v.trim() === '' ? '' : String(Math.round(Number(v) / pool)) });
  const setsDistance = sets.reduce((s, x) => s + seriesMeters(Number(x.reps), Number(x.laps), pool), 0);
  const updSet = (i: number, patch: Partial<SwimSet>) => setSets(sets.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const updGym = (i: number, patch: Partial<GymSet>) => setGym(gym.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const presets = PRESETS.filter(([, m]) => m % pool === 0);

  async function submit(e: Event) {
    e.preventDefault(); setError('');
    const duration = n(f.duration);
    if (!duration || duration <= 0) { setError('Escribe cuántos minutos duró el entreno.'); return; }
    if (rpe == null) { setError('Elige qué tan duro fue.'); return; }
    const id = newId();
    const swim = kind !== 'gym';
    const distance = kind === 'series' ? (setsDistance || null) : n(f.meters);
    await save('workout', {
      id, local_date: queryDate() ?? todayLocal(), started_at: null, kind: swim ? 'swim' : 'gym',
      stroke: swim ? f.stroke : null, duration_min: duration, moving_min: swim ? n(f.moving) : null,
      distance_m: swim ? distance : null, avg_hr: n(f.hr), swolf: swim ? n(f.swolf) : null,
      kcal_device: n(f.kcal), rpe, notes: f.notes || null, source: 'manual',
    });
    if (kind === 'series') {
      let ord = 0;
      for (const s of sets) {
        if (!Number(s.reps) || !Number(s.laps)) continue;
        await save('swim_set', {
          id: newId(), workout_id: id, ord: ++ord, block: s.block, reps: Number(s.reps), distance_m: Number(s.laps) * pool,
          stroke: s.stroke, rest_s: s.rest_s, send_off_s: seconds(s.send_off),
          equipment: s.equipment.length ? JSON.stringify(s.equipment) : null,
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
        {([['rapida', 'Natación'], ['series', 'Series'], ['gym', 'Ejercicios']] as [Kind, string][]).map(([k, l]) => (
          <button type="button" role="tab" aria-selected={kind === k} class={kind === k ? 'tab on' : 'tab'} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>
      {kind !== 'gym' && <p class="muted">Alberca de {pool} m. <a href="/perfil">Cambiar</a></p>}
      <form onSubmit={submit}>
        <div class="grid2">
          <div><label for="dur">Duración (min)</label><input id="dur" type="number" inputMode="numeric" value={f.duration} onInput={set('duration')} /></div>
          {kind !== 'gym' && <div><label for="mov">Tiempo nadando (min)</label><input id="mov" type="number" inputMode="numeric" value={f.moving} onInput={set('moving')} /></div>}
        </div>

        {kind === 'rapida' && (
          <>
            <div class="grid2">
              <div><label for="laps">Largos</label>
                <input id="laps" type="number" inputMode="numeric" value={f.laps} onInput={(e) => setLaps((e.target as HTMLInputElement).value)} /></div>
              <div><label for="meters">Metros</label>
                <input id="meters" type="number" inputMode="numeric" value={f.meters} onInput={(e) => setMeters((e.target as HTMLInputElement).value)} /></div>
            </div>
            <details class="more">
              <summary>Datos del reloj (opcional)</summary>
              <div class="grid2">
                <div><label for="swolf">SWOLF</label><input id="swolf" type="number" inputMode="numeric" value={f.swolf} onInput={set('swolf')} /></div>
                <div><label for="hr">FC media</label><input id="hr" type="number" inputMode="numeric" value={f.hr} onInput={set('hr')} /></div>
                <div><label for="kcal">Kcal del reloj</label><input id="kcal" type="number" inputMode="numeric" value={f.kcal} onInput={set('kcal')} /></div>
              </div>
            </details>
          </>
        )}

        {kind !== 'gym' && (
          <><label for="stroke">Estilo principal</label>
            <select id="stroke" value={f.stroke} onChange={set('stroke')}>{STROKES.map((s) => <option value={s}>{s}</option>)}</select></>
        )}

        {kind === 'series' && (
          <section aria-label="Series">
            <p class="muted">Toca una serie común o agrega la tuya en largos.</p>
            <div class="chips">
              {presets.map(([r, m]) => (
                <button type="button" class="chip" aria-label={`Agregar ${r}×${m}`}
                  onClick={() => setSets([...sets, emptySet(String(r), String(m / pool))])}>{r}×{m}</button>
              ))}
            </div>
            {sets.map((s, i) => {
              const k = i + 1;
              return (
                <fieldset class="set">
                  <legend>Serie {k} <span class="muted num">= {seriesMeters(Number(s.reps), Number(s.laps), pool)} m</span></legend>
                  <div class="grid2">
                    <div><label for={`r${i}`}>Repeticiones</label>
                      <input id={`r${i}`} aria-label={`Repeticiones, serie ${k}`} type="number" inputMode="numeric" value={s.reps} onInput={(e) => updSet(i, { reps: (e.target as HTMLInputElement).value })} /></div>
                    <div><label for={`l${i}`}>Largos cada una</label>
                      <input id={`l${i}`} aria-label={`Largos por repetición, serie ${k}`} type="number" inputMode="numeric" value={s.laps} onInput={(e) => updSet(i, { laps: (e.target as HTMLInputElement).value })} /></div>
                  </div>
                  <select aria-label={`Estilo, serie ${k}`} value={s.stroke} onChange={(e) => updSet(i, { stroke: (e.target as HTMLSelectElement).value })}>{STROKES.map((x) => <option value={x}>{x}</option>)}</select>
                  <p class="sublabel">Descanso entre repeticiones</p>
                  <div class="chips" role="radiogroup">
                    {RESTS.map((r) => (
                      <label class={s.rest_s === r ? 'chip on' : 'chip'}>
                        <input type="radio" class="sr" name={`rest${i}`} checked={s.rest_s === r} aria-label={`Descanso ${restLabel(r)}, serie ${k}`}
                          onChange={() => updSet(i, { rest_s: r })} />{restLabel(r)}
                      </label>
                    ))}
                  </div>
                  <details class="more">
                    <summary>Más detalles</summary>
                    <label for={`so${i}`}>Salida (cada cuánto sales; se ve en el reloj de ritmo de la alberca)</label>
                    <input id={`so${i}`} aria-label={`Salida, serie ${k}`} placeholder="2:10" value={s.send_off} onInput={(e) => updSet(i, { send_off: (e.target as HTMLInputElement).value })} />
                    <label for={`b${i}`}>Bloque</label>
                    <select id={`b${i}`} value={s.block} onChange={(e) => updSet(i, { block: (e.target as HTMLSelectElement).value })}>{BLOCKS.map((b) => <option value={b}>{b}</option>)}</select>
                    <div class="choices">{EQUIPMENT.map((eq) => (
                      <label><input type="checkbox" checked={s.equipment.includes(eq)} onChange={(e) => updSet(i, {
                        equipment: (e.target as HTMLInputElement).checked ? [...s.equipment, eq] : s.equipment.filter((x) => x !== eq) })} />{eq.replace('_', ' ')}</label>
                    ))}</div>
                  </details>
                  <button type="button" class="link alert" onClick={() => setSets(sets.filter((_, j) => j !== i))}>Quitar serie</button>
                </fieldset>
              );
            })}
            <p><button type="button" class="btn" onClick={() => setSets([...sets, emptySet()])}>Agregar serie</button></p>
            <p class="total">Total: <span class="num">{setsDistance} m</span></p>
          </section>
        )}

        {kind === 'gym' && (
          <section aria-label="Ejercicios">
            <div class="chips" role="radiogroup" aria-label="Dónde">
              {PLACES.map(([v, l]) => (
                <label class={place === v ? 'chip on' : 'chip'}>
                  <input type="radio" class="sr" name="place" checked={place === v} aria-label={l} onChange={() => setPlace(v)} />{l}
                </label>
              ))}
            </div>
            <label for="exq">Buscar ejercicio</label>
            <input id="exq" value={exQ} onInput={(e) => setExQ((e.target as HTMLInputElement).value)} placeholder="cuerda, lagartijas, remo…" />
            {exOffline && <p class="muted">Sin conexión: mostrando ejercicios guardados en el teléfono.</p>}
            <ul class="ex-list">{exercises.slice(0, 24).map((x) => (
              <li><button type="button" class="ex-pick" onClick={() => setGym([...gym, { exercise_id: x.id, name: x.name, images: x.images ?? [], reps: '', weight_kg: '', rir: '' }])}>
                {x.images?.[0] ? <img src={x.images[0]} alt="" loading="lazy" width={96} height={64} /> : <span class="ex-noimg" aria-hidden="true" />}
                <span>{x.name}<br /><small class="muted">{x.muscle_groups.slice(0, 3).join(', ')}</small></span>
              </button></li>
            ))}</ul>
            {gym.map((g, i) => (
              <fieldset class="set">
                <legend>{g.name}</legend>
                {(i === 0 || gym[i - 1].exercise_id !== g.exercise_id) && <ExerciseImages name={g.name} images={g.images} />}
                <div class="grid3">
                  <input aria-label={`Reps ${g.name} ${i + 1}`} placeholder="reps" type="number" inputMode="numeric" value={g.reps} onInput={(e) => updGym(i, { reps: (e.target as HTMLInputElement).value })} />
                  <input aria-label={`Kg ${g.name} ${i + 1}`} placeholder="kg" type="number" inputMode="decimal" step="any" value={g.weight_kg} onInput={(e) => updGym(i, { weight_kg: (e.target as HTMLInputElement).value })} />
                  <input aria-label={`RIR ${g.name} ${i + 1}`} placeholder="RIR" type="number" inputMode="numeric" value={g.rir} onInput={(e) => updGym(i, { rir: (e.target as HTMLInputElement).value })} />
                </div>
                <button type="button" class="link" onClick={() => setGym([...gym.slice(0, i + 1), { ...g, reps: '', rir: '' }, ...gym.slice(i + 1)])}>Otra serie</button>
                <button type="button" class="link alert" onClick={() => setGym(gym.filter((_, j) => j !== i))}>Quitar</button>
              </fieldset>
            ))}
          </section>
        )}

        <EffortPicker value={rpe} onChange={setRpe} />
        <label for="notes">Notas</label>
        <textarea id="notes" rows={2} value={f.notes} onInput={set('notes')} placeholder="hombro derecho tenso, buena técnica…" />
        {error && <p class="error" role="alert">{error}</p>}
        <p><button class="btn primary">Guardar entreno</button></p>
      </form>
    </main>
  );
}
