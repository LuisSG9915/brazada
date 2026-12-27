import { useEffect, useRef, useState } from 'preact/hooks';
import { newId } from '../../shared/ids';
import { formatShortDateEs } from '../../shared/dates';
import { fmtWeight } from '../../shared/units';
import { getUnits } from '../units';
import { todayLocal } from '../today';
import { isMinorProfile } from '../consent-gate';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { WeightField } from './UnitFields';

/** Se guardó un peso: Progreso lo pinta sin recargar. */
export const WEIGHT_EVENT = 'brazada:weight';
export type WeightSaved = { date: string; kg: number };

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
  const form = useRef<HTMLFormElement>(null);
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
    </form>
  );
}
