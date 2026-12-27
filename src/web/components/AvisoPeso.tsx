import { lastSets, type LastSet } from '../own-routine';
import { useEffect, useState } from 'preact/hooks';
import { isUnusualWeight, usualWeight, type StrengthSet, type StrengthWorkout } from '../../shared/strength';
import { fmtWeight } from '../../shared/units';
import { localDb } from '../db/local';
import { getUnits } from '../units';

/** Peso que suele mover en cada ejercicio, para avisar de un error al escribirlo. */
export function useUsualWeights(ids: string[], exceptWorkoutId?: string): Map<string, number | null> {
  const [usual, setUsual] = useState<Map<string, number | null>>(new Map());
  const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    if (!key) return;
    let off = false;
    void (async () => {
      const list = key.split(',');
      const sets = (await localDb.table('gym_set').where('exercise_id').anyOf(list).toArray()) as StrengthSet[];
      const workouts = (await localDb.table('workout').bulkGet([...new Set(sets.map((s) => s.workout_id))])).filter(
        Boolean,
      ) as StrengthWorkout[];
      if (!off) setUsual(new Map(list.map((id) => [id, usualWeight(workouts, sets, id, exceptWorkoutId)])));
    })().catch(() => undefined);
    return () => {
      off = true;
    };
  }, [key, exceptWorkoutId]);
  return usual;
}

/** Lo de la vez pasada de cada ejercicio, hasta `date`. Solo se muestra: no se da por hecho. */
export function useLastSets(ids: string[], date: string): Map<string, LastSet> {
  const [last, setLast] = useState<Map<string, LastSet>>(new Map());
  const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    if (!key) return;
    let off = false;
    lastSets(key.split(','), date)
      .then((m) => {
        if (!off) setLast(m);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [key, date]);
  return last;
}

/** Aviso que no bloquea. Mientras no se lee el historial (`undefined`) no dice nada. */
export function AvisoPeso({ kg, usual }: { kg: number | null; usual: number | null | undefined }) {
  if (!kg || usual === undefined || !isUnusualWeight(kg, usual)) return null;
  return (
    <p class="muted field-hint" role="status">
      {usual == null
        ? 'Es un peso muy alto. Revisa si está bien.'
        : `Es mucho más de lo que sueles levantar (${fmtWeight(usual, getUnits())}). Revisa si está bien.`}
    </p>
  );
}
