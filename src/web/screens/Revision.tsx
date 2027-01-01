import { useEffect, useState } from 'preact/hooks';
import { weightOut, weightUnit } from '../../shared/units';
import { getUnits, mToSwim, swimUnit } from '../units';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { todayLocal } from '../today';
import { weekReview, type WeekReview, type WeeklyReviewExtras } from '../../shared/weekly-review';
import { tdeeStatusCopy, type Progress, type TdeeStatus } from '../../shared/progress';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { formatHours } from '../../shared/sleep';
import { Mascot } from '../components/Mascot';
import { getMascotName } from '../mascot-name';
import { notifyTali, PROGRESS_CACHE_KEY as CACHE_KEY } from '../tali';
import { markWeekReviewSeen, reviewEnd } from '../week-review-seen';
import { loadWeekCheck, type WeekCheck } from '../db/week-plan';
import { PlanVsDone } from '../components/PlanVsDone';
import { DATA_PULLED_EVENT } from '../sync-status';
import { weekKey, getReflection, saveReflection } from '../week-notes';
import { WeekGoalsEditor } from '../components/WeekGoalsCard';
import { IconBack } from '../components/Icons';
import { navigateBack } from '../back';
import { isGentleMode } from '../gentle-mode';

function Delta({ now, before }: { now: number; before: number | undefined }) {
  if (before == null || now === before) return null;
  const d = now - before;
  return (
    <span class="muted">
      {' '}
      · {Math.abs(d)} {d > 0 ? 'más' : 'menos'} que la anterior
    </span>
  );
}

async function localWeeklyExtras(end: string): Promise<WeeklyReviewExtras> {
  const start = addDays(end, -6);
  try {
    const [wellRows, workRows, bodyRows] = await Promise.all([
      localDb.table('wellness').where('local_date').between(start, end, true, true).toArray(),
      localDb.table('workout').where('local_date').between(start, end, true, true).toArray(),
      localDb.table('body_metric').where('local_date').belowOrEqual(end).toArray(),
    ]);
    const sleeps = wellRows
      .filter((w) => !w.deleted_at && typeof w.sleep_h === 'number' && Number.isFinite(w.sleep_h))
      .map((w) => Number(w.sleep_h));
    const avg_sleep_h = sleeps.length > 0 ? sleeps.reduce((s, h) => s + h, 0) / sleeps.length : null;
    const swim_m = workRows
      .filter((w) => !w.deleted_at && w.kind === 'swim' && typeof w.distance_m === 'number' && w.distance_m > 0)
      .reduce((s, w) => s + Number(w.distance_m), 0);
    const waists = bodyRows
      .filter((b) => !b.deleted_at && typeof b.waist_cm === 'number' && Number.isFinite(b.waist_cm))
      .sort(
        (a, b) =>
          String(a.local_date).localeCompare(String(b.local_date)) ||
          String(a.updated_at ?? '').localeCompare(String(b.updated_at ?? '')),
      );
    const waistNow = [...waists].reverse().find((b) => b.local_date >= start);
    const waistBase = [...waists].reverse().find((b) => b.local_date < start);
    const waist_delta_cm = waistNow && waistBase ? Number(waistNow.waist_cm) - Number(waistBase.waist_cm) : null;
    return { avg_sleep_h, swim_m: swim_m > 0 ? swim_m : null, waist_delta_cm };
  } catch {
    return {};
  }
}

type SavedProgress = Progress & WeeklyReviewExtras;
/** Lo guardado, sin los días posteriores a `end`. Los promedios del servidor eran de otra semana: se recalculan. */
function until(saved: SavedProgress | undefined, end: string): SavedProgress | undefined {
  if (!saved || saved.end <= end) return saved;
  const { avg_sleep_h: _s, swim_m: _m, waist_delta_cm: _w, ...rest } = saved;
  return { ...rest, end, days: saved.days.filter((d) => d.date <= end) };
}

export function Revision() {
  const gentle = isGentleMode();
  const units = getUnits();
  const [r, setR] = useState<WeekReview | null>(null);
  const [tdeeStatus, setTdeeStatus] = useState<TdeeStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [coach, setCoach] = useState<string[] | null>(null);
  const today = todayLocal();
  const end = reviewEnd(today);
  /** undefined mientras se lee; null si no se pudo. */
  const [check, setCheck] = useState<WeekCheck | null | undefined>(undefined);
  const readWeek = () =>
    void loadWeekCheck(today)
      .then(setCheck)
      .catch(() => setCheck(null));
  useEffect(() => {
    readWeek();
    // Al entrar desde el aviso, los entrenos del reloj o de otro teléfono pueden llegar después.
    window.addEventListener(DATA_PULLED_EVENT, readWeek);
    return () => window.removeEventListener(DATA_PULLED_EVENT, readWeek);
  }, []);

  useEffect(() => {
    let off = false;
    apiJson<{ lines: string[] | null }>(`/api/ai/weekly-review/${todayLocal()}`)
      .then((x) => {
        if (!off && Array.isArray(x?.lines)) setCoach(x.lines);
      })
      .catch(() => undefined); // sin señal o sin IA queda el texto determinista
    return () => {
      off = true;
    };
  }, []);

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const p = await apiJson<Progress & WeeklyReviewExtras>(`/api/progress/${end}`);
        // Lo guardado es «hasta hoy» para Progreso y Tali: la semana pasada no lo reemplaza.
        if (end === today) {
          await localDb.meta.put({ key: CACHE_KEY, value: p });
          notifyTali();
        }
        const localExtras = await localWeeklyExtras(p.end);
        const extras: WeeklyReviewExtras = {
          avg_sleep_h: p.avg_sleep_h ?? localExtras.avg_sleep_h ?? null,
          swim_m: p.swim_m ?? localExtras.swim_m ?? null,
          waist_delta_cm: p.waist_delta_cm ?? localExtras.waist_delta_cm ?? null,
          gentle,
          today,
        };
        if (!off) {
          setR(weekReview(p, extras));
          setTdeeStatus(p.tdee_status ?? null);
        }
      } catch {
        const cached = until((await localDb.meta.get(CACHE_KEY))?.value as SavedProgress | undefined, end);
        const localExtras = cached ? await localWeeklyExtras(cached.end) : {};
        const extras: WeeklyReviewExtras = cached
          ? {
              avg_sleep_h: cached.avg_sleep_h ?? localExtras.avg_sleep_h ?? null,
              swim_m: cached.swim_m ?? localExtras.swim_m ?? null,
              waist_delta_cm: cached.waist_delta_cm ?? localExtras.waist_delta_cm ?? null,
            }
          : {};
        if (!off) {
          setR(cached ? weekReview(cached, { ...extras, gentle, today }) : null);
          setTdeeStatus(cached?.tdee_status ?? null);
          setOffline(true);
        }
      }
      if (!off) setLoaded(true);
    })();
    return () => {
      off = true;
    };
  }, []);

  useEffect(() => {
    if (r) markWeekReviewSeen(todayLocal());
  }, [r]);

  const head = (
    <header class="subbar">
      <a
        class="back-btn"
        href="/progreso"
        aria-label="Volver"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          navigateBack('/progreso');
        }}
      >
        <IconBack size={20} />
      </a>
      <div class="subbar-title">
        <h1>Tu semana</h1>
      </div>
    </header>
  );
  if (!loaded)
    return (
      <main aria-busy="true">
        {head}
        <span class="sr">Cargando tu semana…</span>
        <div class="sk-card" />
        <div class="sk-card" />
      </main>
    );
  if (!r) {
    return (
      <main>
        {head}
        <section class="card empty-progress">
          <Mascot mood="rest" name={getMascotName()} />
          <p>
            <strong>
              {typeof navigator !== 'undefined' && navigator.onLine === false
                ? 'Sin conexión'
                : 'No pudimos cargar tu semana'}
            </strong>
          </p>
          <p class="muted">Abre Progreso con señal una vez para guardar tus datos.</p>
          <button type="button" class="btn" onClick={() => location.reload()}>
            Reintentar
          </button>
        </section>
      </main>
    );
  }
  const mood = r.loggedDays >= 5 ? 'happy' : r.loggedDays > 0 ? 'swim' : 'rest';
  const weightDelta = r.weight_delta_kg ?? r.weightDeltaKg;
  /** Los entrenos están en el teléfono y todavía no en el servidor. */
  const pending = r.empty && check?.view && check.view.done + check.view.extras.length > 0 ? check.view : null;
  /** Domingo o lunes: los 7 días son la semana de calendario. */
  const weekClosed = weekKey(end) === r.start;
  return (
    <main class="screen-enter">
      {head}
      {offline && (
        <p class="banner offline">
          <span>Sin conexión. Mostrando lo último guardado.</span>
        </p>
      )}
      <section class="card streak-card" aria-label="Resumen">
        <Mascot mood={mood} size={72} name={getMascotName()} />
        <div>
          <p class="muted">
            {formatShortDateEs(r.start)} – {formatShortDateEs(r.end)}
          </p>
          {pending ? (
            <p>
              Hiciste {pending.done} de {pending.total} sesiones de tu semana
            </p>
          ) : r.empty ? (
            check !== undefined && <p>Todavía no hay nada de esta semana. Tus metas y tu reflexión siguen aquí.</p>
          ) : r.highlights.length === 0 && r.avg_sleep_h != null ? (
            <p>Dormiste {formatHours(r.avg_sleep_h)} en promedio</p>
          ) : (
            <ul class="week-highlights">
              {r.highlights.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
        </div>
      </section>
      {check && <PlanVsDone check={check} today={today} onChanged={readWeek} />}
      {coach && (
        <section class="card" aria-label="Resumen del coach">
          <h2>Resumen del coach</h2>
          <ul>
            {coach.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>
      )}
      {!r.empty && (
        <section class="card" aria-label="Números">
          <h2>Los números</h2>
          <p class="muted">
            {weekClosed ? 'Semana' : 'Últimos 7 días'} · {formatShortDateEs(r.start)} – {formatShortDateEs(r.end)}
          </p>
          <dl class="week-stats">
            {r.loggedDays > 0 && (
              <>
                <dt>Días registrados</dt>
                <dd>
                  <span class="num">{r.loggedDays}</span>/7
                  <Delta now={r.loggedDays} before={r.prev?.loggedDays} />
                </dd>
              </>
            )}
            {!gentle && r.avgKcal != null && (
              <>
                <dt>Calorías por día</dt>
                <dd>
                  <span class="num">{r.avgKcal}</span> kcal
                  {r.targets && <span class="muted"> · meta {Math.round(r.targets.kcal)}</span>}
                </dd>
              </>
            )}
            {r.avgProtein != null && (
              <>
                <dt>Proteína por día</dt>
                <dd>
                  <span class="num">{Math.round(r.avgProtein)}</span> g
                  {r.targets && <span class="muted"> · meta {Math.round(r.targets.protein_g)}</span>}
                </dd>
              </>
            )}
            <dt>Entrenos</dt>
            <dd>
              <span class="num">{r.workouts}</span>
              <Delta now={r.workouts} before={r.prev?.workouts} />
            </dd>
            {r.swim_m != null && r.swim_m > 0 && (
              <>
                <dt>Natación</dt>
                <dd>
                  <span class="num">{mToSwim(r.swim_m)}</span> {swimUnit()}
                </dd>
              </>
            )}
            {r.avg_sleep_h != null && (
              <>
                <dt>Sueño promedio</dt>
                <dd>
                  <span class="num">{formatHours(r.avg_sleep_h)}</span>
                </dd>
              </>
            )}
            {!gentle && (r.weight_ema_kg != null || weightDelta != null) && (
              <>
                <dt>Tendencia de peso</dt>
                <dd>
                  {r.weight_ema_kg != null && (
                    <>
                      <span class="num">{weightOut(r.weight_ema_kg, units)}</span> {weightUnit(units)}
                    </>
                  )}
                  {weightDelta != null && (
                    <span class={r.weight_ema_kg != null ? 'muted' : ''}>
                      {r.weight_ema_kg != null ? ' (' : ''}
                      <span class="num">
                        {weightDelta > 0 ? '+' : ''}
                        {weightOut(weightDelta, units)}
                      </span>{' '}
                      {weightUnit(units)}
                      {r.weight_ema_kg != null ? ')' : ''}
                    </span>
                  )}
                </dd>
              </>
            )}
          </dl>
        </section>
      )}
      {!gentle &&
        r.loggedDays > 0 &&
        tdeeStatus &&
        (() => {
          const copy = tdeeStatusCopy(tdeeStatus);
          return (
            <section class="card" aria-label="Calibración de calorías">
              <div class="section-head">
                <h2>Calibración de calorías</h2>
                <span class="count-pill">{copy.badge}</span>
              </div>
              {tdeeStatus.tdee_kcal != null && (
                <p>
                  <strong class="num">{tdeeStatus.tdee_kcal} kcal/día</strong> <span class="muted">gasto estimado</span>
                </p>
              )}
              <p class="muted">{copy.detail}</p>
            </section>
          );
        })()}
      <section class="card next-card" aria-label="Para la próxima semana">
        {!pending && (
          <div>
            <p>
              <strong>Para la próxima semana:</strong> {r.tip}
            </p>
            <p class="muted">
              <strong>Acción sugerida:</strong> {r.next_week_action}
            </p>
          </div>
        )}
        <WeekPlanner action={pending ? '' : r.next_week_action} today={todayLocal()} />
      </section>
    </main>
  );
}

/** Reflexión de la semana (se queda en el dispositivo) y metas: el domingo, para la semana que empieza mañana; si no, para la actual. */
function WeekPlanner({ action, today }: { action: string; today: string }) {
  const week = weekKey(addDays(today, 1));
  const [refl, setRefl] = useState(() => getReflection(today));
  return (
    <div class="week-planner">
      <h3>Tu reflexión</h3>
      <label>
        ¿Qué te funcionó?
        <textarea
          rows={2}
          maxLength={1000}
          value={refl.worked}
          onInput={(e) => setRefl({ ...refl, worked: (e.target as HTMLTextAreaElement).value })}
          onBlur={() => saveReflection(today, refl)}
        />
      </label>
      <label>
        ¿Qué cambiarías?
        <textarea
          rows={2}
          maxLength={1000}
          value={refl.change}
          onInput={(e) => setRefl({ ...refl, change: (e.target as HTMLTextAreaElement).value })}
          onBlur={() => saveReflection(today, refl)}
        />
      </label>
      <p class="muted">Tu reflexión solo se guarda en este dispositivo.</p>
      <h3>{week > today ? 'Tus metas para la próxima semana' : 'Tus metas de esta semana'}</h3>
      <WeekGoalsEditor week={week} today={today} suggestion={action} />
    </div>
  );
}
