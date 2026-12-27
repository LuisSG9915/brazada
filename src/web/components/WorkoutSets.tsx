import { useEffect, useState } from 'preact/hooks';
import { fmtWeight, type UnitSystem } from '../../shared/units';
import { isTimedExercise } from '../../shared/progression';
import { localDb } from '../db/local';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { eachText } from '../starting-weight-text';
import { getUnits, mToSwim, swimUnit } from '../units';

type Row = Record<string, unknown>;
export type SetPart = { title: string | null; items: string[] };

const BLOCK_TITLE: Record<string, string> = { calentamiento: 'Calentamiento', principal: 'Pesas', cardio: 'Cardio' };
export const SWIM_BLOCK: Record<string, string> = {
  calentamiento: 'Calentamiento',
  tecnica: 'Técnica',
  principal: 'Principal',
  afloje: 'Afloje',
};
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
const byOrd = (a: Row, b: Row) => Number(a.ord) - Number(b.ord);

/** Texto del detalle de un entreno: partes en orden, cada ejercicio con sus series seguidas en una línea. */
export function summarizeSets(gym: Row[], swim: Row[], names: Map<string, string>, units: UnitSystem): SetPart[] {
  const parts: SetPart[] = [];
  // Versiones anteriores guardaban series sin repeticiones: no dicen nada.
  const rows = gym.filter((r) => r.block === 'calentamiento' || r.block === 'cardio' || Number(r.reps) > 0).sort(byOrd);
  const hasBlocks = rows.some((r) => r.block === 'calentamiento' || r.block === 'cardio');
  const seen = new Set<string>();
  let i = 0;
  while (i < rows.length) {
    const r = rows[i];
    const block = (r.block as string | null) ?? 'principal';
    const id = String(r.exercise_id);
    const inBlock = (x: Row) => ((x.block as string | null) ?? 'principal') === block;
    let run: Row[];
    if (block === 'principal') {
      // En una superserie las series se alternan: se juntan por ejercicio.
      run = rows.filter((x) => inBlock(x) && x.exercise_id === id);
      i++;
      if (seen.has(id)) continue;
      seen.add(id);
    } else {
      let j = i;
      while (j < rows.length && rows[j].exercise_id === id && inBlock(rows[j])) j++;
      run = rows.slice(i, j);
      i = j;
    }
    const name = names.get(id) ?? 'Ejercicio';
    let text: string;
    if (block === 'cardio') {
      const secs = run.map((x) => num(x.duration_s)).filter((s): s is number => s != null);
      const planned = num(run[0].rounds);
      // Seguido y sin rondas recetadas: 20 minutos no son «1 intervalo · 1200 s».
      text =
        !planned && secs.every((s) => s >= 60)
          ? `${name} · ${Math.round(secs.reduce((a, s) => a + s, 0) / 60)} min`
          : `${name} · ${secs.length}${planned ? ` de ${planned}` : ''} ${secs.length === 1 && !planned ? 'intervalo' : 'intervalos'} · ${secs.join(', ')} s`;
    } else if (block === 'calentamiento') {
      text = `${name} · ${run.map((x) => num(x.duration_s)).join(', ')} s`;
    } else {
      const timed = isTimedExercise({ id, name });
      text = `${name} · ${run
        .map((x) => {
          const reps = num(x.reps);
          const kg = num(x.weight_kg);
          if (timed) return `${reps} s`;
          return kg != null ? `${reps} × ${fmtWeight(kg, units)}` : String(reps);
        })
        .join(', ')}${!timed && run.some((x) => num(x.weight_kg)) ? eachText(id) && ` ·${eachText(id)}` : ''}`;
    }
    const title = hasBlocks ? BLOCK_TITLE[block] : null;
    const last = parts[parts.length - 1];
    if (last && last.title === title) last.items.push(text);
    else parts.push({ title, items: [text] });
  }
  const swimItems = [...swim].sort(byOrd).map((s) => {
    const label = SWIM_BLOCK[String(s.block)] ?? 'Serie';
    const rest = num(s.rest_s);
    return `${label} · ${s.reps} × ${mToSwim(Number(s.distance_m))} ${swimUnit()}${s.stroke ? ` ${s.stroke}` : ''}${rest ? ` · ${rest} s desc.` : ''}`;
  });
  if (swimItems.length) parts.push({ title: null, items: swimItems });
  return parts;
}

/** Repetir un entreno guardado o quedarse con él como rutina propia. */
export type WorkoutActions = { onRepeat: (id: string) => void; onSaveRoutine: (id: string) => void };

/** Desplegable «Ver series» de un entreno registrado; no aparece si no hay series guardadas en el teléfono. */
export function WorkoutSets({ workoutId, actions }: { workoutId: string; actions?: WorkoutActions }) {
  const [canRepeat, setCanRepeat] = useState(false);
  const [parts, setParts] = useState<SetPart[]>([]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const live = (r: Row) => !r.deleted_at;
      const gym = (await localDb.table('gym_set').where('workout_id').equals(workoutId).toArray()).filter(live);
      const swim = (await localDb.table('swim_set').where('workout_id').equals(workoutId).toArray()).filter(live);
      if (!gym.length && !swim.length) return;
      const ids = [...new Set(gym.map((g) => String(g.exercise_id)))];
      let found = (await localDb.exercises.bulkGet(ids)).filter(Boolean);
      if (found.length < ids.length) {
        await refreshExerciseCatalog(true);
        found = (await localDb.exercises.bulkGet(ids)).filter(Boolean);
      }
      const names = new Map(found.map((e) => [String(e!.id), String(e!.name)]));
      if (!active) return;
      setParts(summarizeSets(gym, swim, names, getUnits()));
      setCanRepeat(gym.some((g) => (!g.block || g.block === 'principal') && Number(g.reps) > 0));
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [workoutId]);
  if (!parts.length) return null;
  return (
    <>
      <details class="more workout-sets">
        <summary>Ver series</summary>
        {parts.map((p, i) => (
          <div key={i} class="workout-sets-part">
            {p.title && <p class="sublabel">{p.title}</p>}
            <ul>
              {p.items.map((t, k) => (
                <li key={k} class="num">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </details>
      {actions && canRepeat && (
        <div class="goal-actions">
          <button type="button" class="btn" onClick={() => actions.onRepeat(workoutId)}>
            Repetir
          </button>
          <button type="button" class="btn" onClick={() => actions.onSaveRoutine(workoutId)}>
            Guardar como rutina
          </button>
        </div>
      )}
    </>
  );
}
