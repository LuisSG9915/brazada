import { useEffect, useRef, useState } from 'preact/hooks';
import { newId } from '../../shared/ids';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { fmtWeight } from '../../shared/units';
import { getUnits } from '../units';
import { todayLocal } from '../today';
import { isMinorProfile } from '../consent-gate';
import { localDb, remove, save } from '../db/local';
import { syncNow } from '../db/sync';
import { WeightField } from './UnitFields';

/** Se guardó un peso: Progreso lo pinta sin recargar. */
export const WEIGHT_EVENT = 'brazada:weight';
export type WeightSaved = { date: string; kg: number };

/** Se borró un peso: Progreso lo quita sin recargar. */
export const WEIGHT_REMOVED_EVENT = 'brazada:weight-removed';

/** Un cambio mayor que este respecto al último peso suele ser un error de dedo: se pregunta. */
const BIG_CHANGE = 0.05;
const MIN_KG = 30;
const MAX_KG = 250;

/** Un campo y un botón para registrar el peso. Si se repite el mismo día, vale el último. */
export function WeightForm({
  id,
  date,
  autoFocus = false,
  onDone,
}: {
  id: string;
  date: string;
  autoFocus?: boolean;
  onDone?: (msg: string) => void;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [minor, setMinor] = useState(false);
  /** Pesos guardados en el teléfono, del más reciente al más antiguo. */
  const [weights, setWeights] = useState<{ id: string; date: string; kg: number; only: boolean }[]>([]);
  const confirmed = useRef('');
  const form = useRef<HTMLFormElement>(null);
  async function loadWeights() {
    const rows = (await localDb.table('body_metric').toArray()) as Record<string, unknown>[];
    setWeights(
      rows
        .filter((r) => !r.deleted_at && r.weight_kg != null)
        .sort(
          (a, b) =>
            String(b.local_date).localeCompare(String(a.local_date)) ||
            String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')),
        )
        .map((r) => ({
          id: String(r.id),
          date: String(r.local_date),
          kg: Number(r.weight_kg),
          // Una fila con cintura u otra medida no se borra desde aquí: se iría también esa medida.
          only: Object.entries(r).every(([k, v]) => v == null || !/_(cm|pct)$/.test(k)),
        })),
    );
  }
  useEffect(() => {
    void loadWeights().catch(() => undefined);
  }, [date]);
  const ofDay = weights.find((w) => w.date === date);

  async function del() {
    setError('');
    setSaved('');
    try {
      // Si ese día se pesó varias veces se borran todos: si no, aparecería el anterior.
      for (const w of weights) if (w.date === date && w.only) await remove('body_metric', w.id);
    } catch {
      setError('No se pudo borrar. Intenta de nuevo.');
      return;
    }
    await loadWeights().catch(() => undefined);
    await syncNow().catch(() => undefined);
    window.dispatchEvent(new CustomEvent(WEIGHT_REMOVED_EVENT, { detail: { date } }));
    setSaved('Peso borrado');
  }
  useEffect(() => {
    void isMinorProfile().then(setMinor);
  }, []);
  useEffect(() => {
    if (autoFocus) form.current?.querySelector('input')?.focus();
  }, []);

  async function submit(e: Event) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setSaved('');
    const kg = Number(value);
    if (!value || !(kg >= MIN_KG && kg <= MAX_KG)) {
      setError(`Escribe un peso entre ${fmtWeight(MIN_KG, getUnits())} y ${fmtWeight(MAX_KG, getUnits())}.`);
      return;
    }
    const last = weights.find((w) => w.date <= date && w.date >= addDays(date, -60));
    if (last && Math.abs(kg - last.kg) / last.kg > BIG_CHANGE && confirmed.current !== value) {
      confirmed.current = value;
      setError(
        `Tu último peso fue ${fmtWeight(last.kg, getUnits())} (${formatShortDateEs(last.date)}). Si ${fmtWeight(kg, getUnits())} es correcto, toca Guardar otra vez.`,
      );
      return;
    }
    setBusy(true);
    try {
      await save('body_metric', { id: newId(), local_date: date, weight_kg: kg, source: 'manual' });
    } catch {
      setError('No se pudo guardar. Intenta de nuevo.');
      return;
    } finally {
      setBusy(false);
    }
    window.dispatchEvent(new CustomEvent<WeightSaved>(WEIGHT_EVENT, { detail: { date, kg } }));
    void syncNow().catch(() => undefined);
    const msg = `Peso guardado: ${fmtWeight(kg, getUnits())}`;
    setValue('');
    confirmed.current = '';
    void loadWeights().catch(() => undefined);
    if (onDone) onDone(msg);
    else setSaved(msg);
  }

  if (minor)
    return (
      <p class="muted">
        Tali Fitness es para mayores de 18 años: no guarda datos de salud con la fecha de nacimiento de tu perfil.
      </p>
    );
  return (
    <form ref={form} class="weight-form" noValidate onSubmit={(e) => void submit(e)}>
      <WeightField
        id={id}
        label={date === todayLocal() ? 'Peso de hoy' : `Peso del ${formatShortDateEs(date)}`}
        value={value}
        onValue={(v) => {
          setValue(v);
          if (v) setSaved('');
        }}
        min={MIN_KG}
        max={MAX_KG}
      />
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p class="status-ok" role="status">
          {saved}
        </p>
      )}
      <button type="submit" class="btn primary full" disabled={busy}>
        Guardar peso
      </button>
      {ofDay && weights.every((w) => w.date !== date || w.only) && (
        <p class="muted">
          Guardado: {fmtWeight(ofDay.kg, getUnits())}{' '}
          <button type="button" class="link alert" onClick={() => void del()}>
            Borrar este peso
          </button>
        </p>
      )}
    </form>
  );
}
