import { useEffect, useState } from 'preact/hooks';
import { addDays, formatShortDateEs } from '../../shared/dates';
import type { StrengthHistory, StrengthMode, StrengthSession } from '../../shared/strength';
import { fmtWeight, weightOut, weightUnit } from '../../shared/units';
import { loadStrength, type ExerciseStrength } from '../db/strength';
import { DATA_PULLED_EVENT } from '../sync-status';
import { todayLocal } from '../today';
import { getUnits } from '../units';
import { TrendLine } from './TrendLine';

const TOP = 5;
const CHART_SESSIONS = 12;

function fmtBest(mode: StrengthMode, kg: number | null, reps: number): string {
  if (mode === 'time') return `${reps} s`;
  return kg ? `${fmtWeight(kg, getUnits())} × ${reps}` : `${reps} ${reps === 1 ? 'repetición' : 'repeticiones'}`;
}
const fmtRecord = (h: StrengthHistory) => fmtBest(h.mode, h.mode === 'weight' ? h.record.value : null, h.record.reps);
const measure = (h: StrengthHistory, s: StrengthSession) => (h.mode === 'weight' ? s.e1rm : s.best.reps);

/** Sesiones con dato en los últimos 90 días: la misma ventana para el texto y la línea. */
const recent = (h: StrengthHistory, today: string) =>
  h.sessions.filter((s) => s.date >= addDays(today, -90) && measure(h, s) != null);

/** Línea pequeña del ejercicio, con los puntos según su fecha. Con menos de dos no dice nada. */
function Spark({ h }: { h: StrengthHistory }) {
  const pts = recent(h, todayLocal());
  if (pts.length < 2) return null;
  const vals = pts.map((s) => measure(h, s)!);
  const mid = (Math.min(...vals) + Math.max(...vals)) / 2;
  // Rango mínimo del 10 %: un kilo no parece un salto y una serie plana no divide entre cero.
  const span = Math.max(Math.max(...vals) - Math.min(...vals), mid * 0.1, 1);
  const day = (d: string) => Date.parse(d) / 86_400_000;
  const first = day(pts[0].date),
    days = Math.max(1, day(pts.at(-1)!.date) - first);
  const xy = pts.map((s, i) => [
    Math.round((3 + ((day(s.date) - first) / days) * 94) * 10) / 10,
    Math.round((14 - ((vals[i] - mid) / span) * 22) * 10) / 10,
  ]);
  const [x, y] = xy.at(-1)!;
  return (
    <svg class="spark" viewBox="0 0 100 28" aria-hidden="true">
      <polyline points={xy.map((p) => p.join(',')).join(' ')} />
      <circle cx={x} cy={y} r="2.5" />
    </svg>
  );
}

/** Cambio en los últimos 90 días, entre la primera y la última sesión con dato; null si hay menos de 2 semanas entre ambas. */
export function strengthChange(h: StrengthHistory, today: string): number | null {
  const pts = recent(h, today);
  const a = pts[0],
    b = pts.at(-1);
  return a && b && b.date >= addDays(a.date, 14) ? Math.round((measure(h, b)! - measure(h, a)!) * 10) / 10 : null;
}

function changeText(h: StrengthHistory): string | null {
  const c = strengthChange(h, todayLocal());
  if (c == null) return null;
  const v = h.mode === 'weight' ? weightOut(Math.abs(c), getUnits()) : Math.abs(c);
  const unit = h.mode === 'weight' ? weightUnit(getUnits()) : h.mode === 'time' ? 's' : 'rep.';
  return c === 0 ? 'igual que hace 90 días' : `${c > 0 ? '+' : '−'}${v} ${unit} en 90 días`;
}

/** «Tu fuerza» en Progreso: récord y tendencia por ejercicio. Sin series registradas no se pinta. */
export function StrengthCard() {
  const [list, setList] = useState<ExerciseStrength[]>([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const read = () =>
      void loadStrength()
        .then(setList)
        .catch(() => undefined);
    read();
    // La primera descarga puede terminar después de pintar.
    window.addEventListener(DATA_PULLED_EVENT, read);
    return () => window.removeEventListener(DATA_PULLED_EVENT, read);
  }, []);
  if (!list.length) return null;
  return (
    <section class="card" aria-label="Tu fuerza">
      <h2>Tu fuerza</h2>
      <ul class="strength-list">
        {(all ? list : list.slice(0, TOP)).map(({ id, name, history: h }) => (
          <li key={id}>
            <a class="strength-row" href={`/entreno/ejercicio/${encodeURIComponent(id)}`}>
              <strong>{name}</strong>
              <Spark h={h} />
              {h.isNew && <span class="count-pill">Nuevo récord</span>}
              <span class="muted">
                Récord: {fmtRecord(h)}
                {h.e1rm && ` · 1RM estimado ${fmtWeight(h.e1rm.value, getUnits())}`}
                {changeText(h) && ` · ${changeText(h)}`}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {list.length > TOP && !all && (
        <button type="button" class="btn full" onClick={() => setAll(true)}>
          Ver los {list.length} ejercicios
        </button>
      )}
    </section>
  );
}

/** Historial de un ejercicio en su ficha: récord, gráfica y últimas sesiones. */
export function StrengthSection({ id }: { id: string }) {
  const [h, setH] = useState<StrengthHistory | null>(null);
  useEffect(() => {
    let off = false;
    setH(null);
    void loadStrength(id)
      .then((l) => {
        if (!off) setH(l[0]?.history ?? null);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [id]);
  if (!h) return null;
  const units = getUnits();
  const pts = h.sessions.filter((s) => measure(h, s) != null).slice(-CHART_SESSIONS);
  const shown = (s: StrengthSession) => (h.mode === 'weight' ? weightOut(measure(h, s)!, units) : measure(h, s)!);
  const unit = h.mode === 'weight' ? weightUnit(units) : h.mode === 'time' ? 's' : 'repeticiones';
  const step = Math.ceil(pts.length / 4);
  return (
    <section class="card" aria-label="Tu progreso">
      <div class="section-head">
        <h2>Tu progreso</h2>
        {h.isNew && <span class="count-pill">Nuevo récord</span>}
      </div>
      <dl class="week-stats">
        <dt>Récord</dt>
        <dd>
          <span class="num">{fmtRecord(h)}</span> <span class="muted">· {formatShortDateEs(h.record.date)}</span>
        </dd>
        {h.e1rm && (
          <>
            <dt>1RM estimado</dt>
            <dd>
              <span class="num">{fmtWeight(h.e1rm.value, units)}</span>{' '}
              <span class="muted">· {formatShortDateEs(h.e1rm.date)}</span>
            </dd>
          </>
        )}
      </dl>
      {h.e1rm && (
        <p class="muted">
          El 1RM estimado es el peso que podrías levantar una sola vez, calculado con tus series. No hace falta
          probarlo.
        </p>
      )}
      {pts.length > 1 && (
        <TrendLine
          title={h.mode === 'weight' ? `1RM estimado (${unit})` : `Mejor serie (${unit})`}
          view="week"
          color="var(--lane)"
          buckets={pts.map((s) => ({ key: s.date, value: shown(s) }))}
          fmt={(v) => `${v} ${unit}`}
          label={(key, i) => ((pts.length - 1 - i) % step === 0 ? formatShortDateEs(key) : null)}
        />
      )}
      <h3>Últimas sesiones</h3>
      <ul class="strength-list">
        {h.sessions
          .slice(-5)
          .reverse()
          .map((s) => (
            <li key={s.date}>
              <strong>{fmtBest(h.mode, s.best.weight_kg, s.best.reps)}</strong>{' '}
              <span class="muted">
                · {formatShortDateEs(s.date)} · {s.sets} {s.sets === 1 ? 'serie' : 'series'}
              </span>
            </li>
          ))}
      </ul>
    </section>
  );
}
