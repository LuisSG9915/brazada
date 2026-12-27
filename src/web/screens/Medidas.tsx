import { useEffect, useState } from 'preact/hooks';
import { cmToIn, inToCm, lengthOut, lengthUnit } from '../../shared/units';
import { getUnits } from '../units';
import { navigateBack } from '../back';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { formatShortDateEs } from '../../shared/dates';
import { MEASURES, latestWithChange, parseMeasure, type MeasureKey } from '../../shared/body-measures';
import { ProgressPhotos } from '../components/ProgressPhotos';
import { IconBack } from '../components/Icons';
import { isGentleMode } from '../gentle-mode';
import { isMinorProfile } from '../consent-gate';

type BodyRow = { id: string; local_date: string; deleted_at?: string | null } & Partial<
  Record<MeasureKey, number | null>
>;

/** Medidas corporales en cm. Oculta en modo suave: medirse el cuerpo con frecuencia no ayuda a quien tiene una relación difícil con la comida. */
export function Medidas() {
  const gentle = isGentleMode();
  const units = getUnits();
  const [rows, setRows] = useState<BodyRow[]>([]);
  const [minor, setMinor] = useState<boolean | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function load() {
    try {
      setRows((await localDb.table('body_metric').toArray()) as BodyRow[]);
    } catch {
      setRows([]);
    }
  }
  useEffect(() => {
    void load();
    void isMinorProfile().then(setMinor);
  }, []);

  async function submit(e: Event) {
    e.preventDefault();
    setError('');
    setSaved(false);
    const data: Record<string, number> = {};
    try {
      for (const m of MEASURES) {
        const raw = (vals[m.key] ?? '').trim().replace(',', '.');
        // En imperial se escribe en pulgadas: se pasa a cm antes de validar el rango.
        const n = parseMeasure(
          m,
          units === 'imperial' && raw !== '' && Number.isFinite(Number(raw)) ? String(inToCm(Number(raw))) : raw,
        );
        if (n != null) data[m.key] = n;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revisa los valores.');
      return;
    }
    if (Object.keys(data).length === 0) {
      setError('Escribe al menos una medida.');
      return;
    }
    await save('body_metric', { id: newId(), local_date: todayLocal(), ...data, source: 'manual' });
    setVals({});
    setSaved(true);
    await load();
    void syncNow().catch(() => undefined);
  }

  const header = (
    <header class="subbar">
      <a
        class="back-btn"
        href="/perfil/cuerpo"
        aria-label="Volver"
        onClick={(e) => {
          e.preventDefault();
          navigateBack('/perfil/cuerpo');
        }}
      >
        <IconBack size={20} />
      </a>
      <div class="subbar-title">
        <h1>Medidas</h1>
      </div>
    </header>
  );

  if (gentle || minor) {
    return (
      <main class="screen-enter">
        {header}
        <p class="card">
          {gentle
            ? 'Esta sección está oculta mientras uses el modo suave. Si quieres verla, puedes hablarlo con tu profesional de salud.'
            : 'Tali Fitness es para mayores de 18 años: no guarda datos de salud con la fecha de nacimiento de tu perfil.'}
        </p>
        <ProgressPhotos onlyDelete />
      </main>
    );
  }

  return (
    <main class="screen-enter">
      {header}
      <p class="muted card">
        Medir cada 2 a 4 semanas basta. Cambian más lento que el peso y no dicen todo: úsalas como una referencia entre
        varias. Esta información no se envía al Coach.
      </p>
      <form class="card" noValidate onSubmit={(e) => void submit(e)} aria-label="Nuevas medidas">
        <h2>Hoy</h2>
        <p class="muted">Todas son opcionales (en {units === 'imperial' ? 'pulgadas' : 'cm'}).</p>
        {MEASURES.map((m) => (
          <div key={m.key}>
            <label for={`ms-${m.key}`}>
              {m.label} ({lengthUnit(units)})
            </label>
            <input
              id={`ms-${m.key}`}
              type="number"
              inputMode="decimal"
              step="any"
              min={units === 'imperial' ? Math.round(cmToIn(m.min)) : m.min}
              max={units === 'imperial' ? Math.round(cmToIn(m.max)) : m.max}
              value={vals[m.key] ?? ''}
              onInput={(e) => setVals({ ...vals, [m.key]: (e.target as HTMLInputElement).value })}
            />
          </div>
        ))}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p class="status-ok" role="status">
            Guardado.
          </p>
        )}
        <button type="submit" class="btn primary full">
          Guardar
        </button>
      </form>
      <section class="card" aria-label="Última medición">
        <h2>Tus últimas medidas</h2>
        {MEASURES.map((m) => {
          const l = latestWithChange(rows, m.key);
          return l ? (
            <p key={m.key}>
              <strong>{m.label}</strong> <span class="num">{lengthOut(l.value, units)}</span> {lengthUnit(units)}
              <span class="muted">
                {' '}
                · {formatShortDateEs(l.date)}
                {l.change != null && l.change !== 0
                  ? ` · ${l.change > 0 ? '+' : ''}${lengthOut(l.change, units)} ${lengthUnit(units)} desde la anterior`
                  : ''}
              </span>
            </p>
          ) : null;
        })}
        {!MEASURES.some((m) => latestWithChange(rows, m.key)) && <p class="muted">Aún no hay medidas.</p>}
      </section>
      {minor === false && <ProgressPhotos />}
    </main>
  );
}
