import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs } from '../../shared/dates';
import { weekdayIndex, type DayActivity } from '../../shared/training-profile';
import type { SessionRow, WeekAdjustment } from '../../shared/week-plan';
import {
  adjustmentDismissed,
  applyAdjustment,
  dismissAdjustment,
  type ChangeFailure,
  type UndoResult,
  type WeekCheck,
} from '../db/week-plan';

const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
/** Actividades de la semana y de los entrenos, dentro de una frase. */
const NAME: Record<string, string> = {
  natacion: 'natación',
  gimnasio: 'gimnasio',
  fuerza: 'gimnasio',
  casa: 'entreno en casa',
  caminata: 'caminata',
  carrera: 'carrera',
  bici: 'bici',
  futbol: 'fútbol',
  cardio: 'cardio',
};
const nameOf = (a: DayActivity | string | null | undefined) => (a && NAME[a]) || 'otro entreno';
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const dayName = (date: string) => DAYS[weekdayIndex(date)]!;

const OFFLINE = 'Necesitas conexión para cambiar tu semana.';
const FAILED = 'No se pudo cambiar tu semana. Inténtalo de nuevo.';
const CHANGED = 'Tu semana cambió en otro teléfono. La volvimos a revisar.';
const FAILURE: Record<ChangeFailure, string> = { cambio: CHANGED, sin_red: OFFLINE, error: FAILED };

function statusText(r: SessionRow, today: string): string {
  switch (r.status) {
    case 'hecho':
      return '✓ Hecho';
    case 'movido':
      return `✓ La hiciste el ${dayName(r.workout!.date)}`;
    case 'otra':
      return `✓ Hiciste ${nameOf(r.workout!.activity)}`;
    case 'pendiente':
      return r.date === today ? 'Hoy' : 'Falta';
    default:
      return 'No se hizo';
  }
}

function proposal(a: Exclude<WeekAdjustment, { kind: 'nada' }>): string {
  if (a.kind === 'mover') return `Pasar ${nameOf(a.entry.activity)} del ${DAYS[a.from]} al ${DAYS[a.to]}`;
  if (a.kind === 'bajar') return `Pasar de ${a.before} a ${a.after} días: descansar el ${DAYS[a.day]}`;
  return `${a.minutes - a.entry.minutes} minutos más el ${DAYS[a.day]}`;
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Ajuste de la semana en un toque. Guarda aquí cómo deshacerlo: no depende de que la propuesta se siga calculando. */
function Adjustment({ check, today, onChanged }: { check: WeekCheck; today: string; onChanged: () => void }) {
  const online = useOnline();
  const [hidden, setHidden] = useState(() => adjustmentDismissed(check.monday));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [undo, setUndo] = useState<(() => Promise<UndoResult>) | null>(null);
  const [settled, setSettled] = useState(false);

  /** Solo si cambió en otro teléfono hay que releer: hacerlo tras aplicar quitaría «Deshacer». */
  function failed(reason: ChangeFailure) {
    setMessage(FAILURE[reason]);
    if (reason === 'cambio') {
      setUndo(null);
      onChanged();
    }
  }

  async function run(job: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await job();
    } catch {
      setMessage(FAILED);
    } finally {
      setBusy(false);
    }
  }

  const apply = (a: WeekAdjustment) =>
    run(async () => {
      const r = await applyAdjustment(check.week, a, today);
      if (!r.ok) return failed(r.reason);
      setUndo(() => r.undo);
      setSettled(true);
      setMessage(weekdayIndex(today) === 6 ? 'Listo, desde mañana.' : 'Listo, desde esta semana.');
    });
  const revert = () =>
    run(async () => {
      const r = await undo!();
      if (r !== 'ok') return failed(r);
      setUndo(null);
      setMessage('Tu semana quedó como estaba.');
    });

  const a = check.adjustment;
  const status = (
    <p role="status" class={message ? undefined : 'sr'}>
      {message}
    </p>
  );
  if (settled)
    return (
      <div class="week-adjust">
        {status}
        {undo && (
          <button type="button" class="btn" disabled={busy} onClick={() => void revert()}>
            Deshacer
          </button>
        )}
      </div>
    );
  if (!a || hidden) return message ? <div class="week-adjust">{status}</div> : null;
  if (a.kind === 'nada') return <p class="muted">Tu semana te está funcionando. Sin cambios.</p>;
  return (
    <div class="week-adjust">
      <p class="muted">Un ajuste para tu semana:</p>
      <p>
        <strong>{proposal(a)}</strong>
      </p>
      <div class="week-adjust-actions">
        <button type="button" class="btn primary" disabled={busy || !online} onClick={() => void apply(a)}>
          Aplicar a mi semana
        </button>
        <button
          type="button"
          class="btn"
          disabled={busy}
          onClick={() => {
            dismissAdjustment(check.monday);
            setHidden(true);
          }}
        >
          Ahora no
        </button>
      </div>
      {!online && !message && <p class="muted">{OFFLINE}</p>}
      {status}
    </div>
  );
}

/** Lo que tocaba de lunes a domingo, lo que se hizo y, si hace falta, un ajuste. */
export function PlanVsDone({
  check,
  today,
  onChanged,
}: {
  check: WeekCheck;
  today: string;
  /** La semana cambió en otro teléfono: hay que volver a leerla. */
  onChanged: () => void;
}) {
  const { view } = check;
  return (
    <section class="card" aria-label="Planeado y hecho">
      <div class="section-head">
        <h2>Planeado y hecho</h2>
        {view && (
          <span class="count-pill">
            {view.done} de {view.total}
          </span>
        )}
      </div>
      <p class="muted">
        Lunes a domingo · {formatShortDateEs(check.monday)} – {formatShortDateEs(check.sunday)}
        {today < check.sunday && ' · en curso'}
      </p>
      {view ? (
        <>
          <ul class="plan-vs-done">
            {view.rows.map((r) => (
              <li key={r.date}>
                <span class="muted">{SHORT[weekdayIndex(r.date)]}</span>
                <span>{capital(nameOf(r.entry.activity))}</span>
                <span class={r.workout ? undefined : 'muted'}>{statusText(r, today)}</span>
              </li>
            ))}
          </ul>
          {view.extras.length > 0 && (
            <p class="muted">
              También: {view.extras.map((w) => `${nameOf(w.activity)} el ${dayName(w.local_date)}`).join(', ')}
            </p>
          )}
          {!check.exact && <p class="muted">Según tu semana de ahora.</p>}
          <Adjustment key={check.monday} check={check} today={today} onChanged={onChanged} />
        </>
      ) : (
        <p>
          <a href="/perfil/entrenamiento">Elige tus días y aquí verás cómo te fue</a>
        </p>
      )}
    </section>
  );
}
