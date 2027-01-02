import { useEffect, useState } from 'preact/hooks';
import { inToCm, lengthOut, lengthUnit } from '../../shared/units';
import { getUnits } from '../units';
import { parentRouteFor, navigateBack } from '../back';
import { localDb, remove, save } from '../db/local';
import { DATA_PULLED_EVENT } from '../sync-status';
import { Sheet } from '../components/Sheet';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { formatShortDateEs } from '../../shared/dates';
import {
  MEASURES,
  latestWithChange,
  measureDays,
  parseMeasure,
  type MeasureDay,
  type MeasureKey,
} from '../../shared/body-measures';
import { ProgressPhotos } from '../components/ProgressPhotos';
import { IconBack } from '../components/Icons';
import { isGentleMode } from '../gentle-mode';
import { isMinorProfile } from '../consent-gate';

type BodyRow = {
  id: string;
  local_date: string;
  updated_at?: string;
  deleted_at?: string | null;
  weight_kg?: number | null;
} & Partial<Record<MeasureKey, number | null>>;

const alive = async () => ((await localDb.table('body_metric').toArray()) as BodyRow[]).filter((r) => !r.deleted_at);

/** Filas con alguna medida de ese día, la más nueva primero. */
const measureRows = async (date: string) =>
  (await alive())
    .filter((r) => r.local_date === date && MEASURES.some((m) => r[m.key] != null))
    .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));

/** Días del historial a la vista: más empujan las fotos muy abajo. */
const RECENT_DAYS = 5;

const NO_MEASURES = Object.fromEntries(MEASURES.map((m) => [m.key, null]));

/** Quita las medidas de una fila sin llevarse el peso que comparta con ellas. */
const clearMeasures = (r: BodyRow) =>
  r.weight_kg == null ? remove('body_metric', r.id) : save('body_metric', { ...r, ...NO_MEASURES });

function MeasureSheet({
  date,
  day,
  onClose,
  onDone,
}: {
  date: string;
  day?: MeasureDay;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const units = getUnits();
  // En imperial se escribe en pulgadas.
  const [initial] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      MEASURES.map((m) => [m.key, day?.values[m.key] != null ? String(lengthOut(day.values[m.key]!, units)) : '']),
    ),
  );
  const [vals, setVals] = useState(initial);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  async function submit(e: Event) {
    e.preventDefault();
    setError('');
    const data: Partial<Record<MeasureKey, number>> = {};
    try {
      for (const m of MEASURES) {
        const raw = vals[m.key]!.trim().replace(',', '.');
        // Lo que no se tocó conserva sus centímetros: convertir de ida y vuelta lo movería.
        if (raw === initial[m.key] && day?.values[m.key] != null) data[m.key] = day.values[m.key];
        else {
          const cm =
            units === 'imperial' && raw !== '' && Number.isFinite(Number(raw)) ? String(inToCm(Number(raw))) : raw;
          const n = parseMeasure(m, cm);
          if (n != null) data[m.key] = n;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revisa los valores.');
      return;
    }
    if (Object.keys(data).length === 0) {
      setError(day ? 'Escribe al menos una medida o usa Borrar.' : 'Escribe al menos una medida.');
      return;
    }
    try {
      const [base, ...extra] = await measureRows(date);
      if (base) await save('body_metric', { ...base, ...NO_MEASURES, ...data });
      else await save('body_metric', { id: newId(), local_date: date, ...data, source: 'manual' });
      for (const r of extra) await clearMeasures(r);
    } catch {
      setError('No se pudo guardar en este teléfono. Inténtalo de nuevo.');
      return;
    }
    onDone('Guardado.');
  }

  async function del() {
    try {
      for (const r of await measureRows(date)) await clearMeasures(r);
    } catch {
      setError('No se pudo borrar. Inténtalo de nuevo.');
      return;
    }
    onDone('Borrado.');
  }

  return (
    <Sheet
      title={date === todayLocal() ? 'Medidas de hoy' : `Medidas del ${formatShortDateEs(date)}`}
      onClose={onClose}
    >
      <form noValidate onSubmit={(e) => void submit(e)}>
        <p class="muted">Todas son opcionales (en {units === 'imperial' ? 'pulgadas' : 'cm'}).</p>
        {MEASURES.map((m) => (
          <div key={m.key}>
            <label for={`ms-${m.key}`}>
              {m.label} ({lengthUnit(units)})
            </label>
            <input
              id={`ms-${m.key}`}
              // De texto: uno numérico entrega vacío si no entiende algo, y vacío borra la medida.
              type="text"
              inputMode="decimal"
              value={vals[m.key]}
              onInput={(e) => setVals({ ...vals, [m.key]: (e.target as HTMLInputElement).value })}
            />
          </div>
        ))}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" class="btn primary full">
          Guardar
        </button>
      </form>
      {day &&
        (confirming ? (
          <div class="item-row">
            <button type="button" class="link alert tap" onClick={() => void del()}>
              Sí, borrar
            </button>
            <button type="button" class="link tap" onClick={() => setConfirming(false)}>
              Cancelar
            </button>
          </div>
        ) : (
          <button type="button" class="link alert tap" onClick={() => setConfirming(true)}>
            Borrar
          </button>
        ))}
    </Sheet>
  );
}

/** Medidas corporales en cm. Oculta en modo suave: medirse el cuerpo con frecuencia no ayuda a quien tiene una relación difícil con la comida. */
export function Medidas() {
  const gentle = isGentleMode();
  const units = getUnits();
  const [rows, setRows] = useState<BodyRow[] | null>(null);
  const [minor, setMinor] = useState<boolean | null>(null);
  /** Día que se está anotando o corrigiendo. */
  const [editing, setEditing] = useState('');
  const [status, setStatus] = useState('');
  const [allDays, setAllDays] = useState(false);

  async function load() {
    try {
      setRows(await alive());
    } catch {
      setRows([]);
    }
  }
  useEffect(() => {
    void load();
    void isMinorProfile().then(setMinor);
    const reload = () => void load();
    // Al volver a la app puede ser otro día: el botón tiene que decirlo.
    const onVisible = () => {
      if (document.visibilityState !== 'hidden') void load();
    };
    window.addEventListener(DATA_PULLED_EVENT, reload);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(DATA_PULLED_EVENT, reload);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const days = measureDays(rows ?? []);
  const today = todayLocal();
  const open = (date: string) => {
    setStatus('');
    setEditing(date);
  };
  async function done(message: string) {
    setEditing('');
    await load();
    setStatus(message);
    void syncNow().catch(() => undefined);
  }

  const header = (
    <header class="subbar">
      <a
        class="back-btn"
        href={parentRouteFor('/medidas', location.search)}
        aria-label="Volver"
        onClick={(e) => {
          e.preventDefault();
          navigateBack(parentRouteFor('/medidas', location.search));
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
      <section class="card" aria-label="Tus medidas">
        <h2>Tus medidas</h2>
        {days.length > 0 && (
          <ul class="measure-list">
            {MEASURES.map((m) => {
              const l = latestWithChange(rows!, m.key);
              return l ? (
                <li key={m.key}>
                  <strong>{m.label}</strong>
                  <span class="measure-value num">
                    <span>{lengthOut(l.value, units)}</span> {lengthUnit(units)}
                  </span>
                  <span class="muted">
                    {formatShortDateEs(l.date)}
                    {l.change != null && l.change !== 0
                      ? ` · ${l.change > 0 ? '+' : ''}${lengthOut(l.change, units)} ${lengthUnit(units)} desde la anterior`
                      : ''}
                  </span>
                </li>
              ) : null;
            })}
          </ul>
        )}
        {rows && days.length === 0 && <p class="muted">Aún no hay medidas.</p>}
        {status && (
          <p class="status-ok" role="status">
            {status}
          </p>
        )}
        {rows && (
          <button type="button" class="btn primary full" onClick={() => open(todayLocal())}>
            {days[0]?.date === today ? 'Corregir las de hoy' : 'Agregar medidas'}
          </button>
        )}
      </section>
      {days.length > 0 && (
        <section class="card" aria-label="Historial">
          <h2>Historial</h2>
          <ul class="measure-history">
            {(allDays ? days : days.slice(0, RECENT_DAYS)).map((d) => (
              <li key={d.date}>
                <button type="button" onClick={() => open(d.date)}>
                  <strong>
                    {formatShortDateEs(d.date)}
                    {d.date.slice(0, 4) !== today.slice(0, 4) ? ` ${d.date.slice(0, 4)}` : ''}
                  </strong>
                  <span class="muted num">
                    {MEASURES.filter((m) => d.values[m.key] != null)
                      .map((m) => `${m.label} ${lengthOut(d.values[m.key]!, units)}`)
                      .join(' · ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!allDays && days.length > RECENT_DAYS && (
            <button type="button" class="link tap" onClick={() => setAllDays(true)}>
              Ver los {days.length} días
            </button>
          )}
        </section>
      )}
      <p class="muted card">
        Medir cada 2 a 4 semanas basta. Cambian más lento que el peso y no dicen todo: úsalas como una referencia entre
        varias. Esta información no se envía al Coach.
      </p>
      {minor === false && <ProgressPhotos />}
      {editing && (
        <MeasureSheet
          date={editing}
          day={days.find((d) => d.date === editing)}
          onClose={() => setEditing('')}
          onDone={(message) => void done(message)}
        />
      )}
    </main>
  );
}
