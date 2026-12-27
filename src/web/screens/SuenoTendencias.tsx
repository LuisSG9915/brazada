import { useEffect, useState } from 'preact/hooks';
import { Jargon } from '../components/Jargon';
import { useLocation } from 'preact-iso';
import { localDb } from '../db/local';
import { todayLocal } from '../today';
import { addDays, formatShortDateEs } from '../../shared/dates';
import {
  formatHours,
  parseSleepStages,
  scoreBand,
  SCORE_BAND_LABEL,
  STAGE_ORDER,
  STAGE_LABEL,
  STAGE_RANGE,
  DURATION_RANGE,
  type StageTotals,
} from '../../shared/sleep';
import { aggregateTrend, shiftPeriod, trendRange, type TrendRow, type TrendView } from '../../shared/sleep-trends';
import { Meter } from '../components/Meter';
import { StageBar } from '../components/Hipnograma';
import { TrendBars } from '../components/TrendBars';
import { TrendLine } from '../components/TrendLine';
import { Mascot } from '../components/Mascot';
import { getMascotName } from '../mascot-name';
import { IconChevronLeft, IconChevronRight } from '../components/Icons';

const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
const VIEW_PARAM: Record<TrendView, string> = { week: 'semana', month: 'mes', year: 'ano' };

function periodLabel(view: TrendView, start: string, end: string): string {
  if (view === 'week') return `${formatShortDateEs(start)} – ${formatShortDateEs(end)}`;
  if (view === 'month') {
    const t = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
      new Date(`${start}T00:00:00Z`),
    );
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  return start.slice(0, 4);
}

/** Tendencias de sueño por semana, mes o año: resumen, duración, puntuación y fases promedio. */
export function SuenoTendencias({ view, date }: { view: TrendView; date: string }) {
  const { route } = useLocation();
  const [rows, setRows] = useState<TrendRow[] | null>(null);
  const today = todayLocal();
  const range = trendRange(view, date);

  useEffect(() => {
    let alive = true;
    setRows(null);
    // 7 días antes del rango alimentan solo la regularidad de la puntuación.
    localDb
      .table('wellness')
      .where('local_date')
      .between(addDays(range.start, -7), range.end, true, true)
      .toArray()
      .then((rs) => {
        if (!alive) return;
        setRows(
          rs
            .filter(
              (r) =>
                !r.deleted_at && (r.sleep_h != null || r.resting_hr != null || r.hrv_ms != null || r.spo2_pct != null),
            )
            .map((r) => ({
              date: String(r.local_date),
              sleep_h: num(r.sleep_h),
              bed_time: (r.bed_time as string) ?? null,
              wake_time: (r.wake_time as string) ?? null,
              stages: parseSleepStages(r.sleep_stages),
              resting_hr: num(r.resting_hr),
              hrv_ms: num(r.hrv_ms),
              spo2_pct: num(r.spo2_pct),
            })),
        );
      });
    return () => {
      alive = false;
    };
  }, [view, range.start, range.end]);

  const agg = rows ? aggregateTrend(rows, view, date) : null;
  const s = agg?.summary;
  const href = (d: string) => `/sueno?view=${VIEW_PARAM[view]}&date=${d}`;
  const prevHref = href(shiftPeriod(view, date, -1));
  const nextHref = href(shiftPeriod(view, date, 1));
  const replaceNav = (target: string) => (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    route?.(target, true);
  };
  const hasNext = trendRange(view, shiftPeriod(view, date, 1)).start <= today;
  const totals: StageTotals | null = s?.stages
    ? { total_min: STAGE_ORDER.reduce((a, k) => a + s.stages![k].min, 0), stages: s.stages }
    : null;

  return (
    <>
      <nav class="period-nav" aria-label="Cambiar de periodo">
        <a class="back-btn" href={prevHref} aria-label="Periodo anterior" onClick={replaceNav(prevHref)}>
          <IconChevronLeft size={20} />
        </a>
        <strong>{periodLabel(view, range.start, range.end)}</strong>
        {hasNext ? (
          <a class="back-btn" href={nextHref} aria-label="Periodo siguiente" onClick={replaceNav(nextHref)}>
            <IconChevronRight size={20} />
          </a>
        ) : (
          <span class="back-btn" aria-hidden="true" style={{ visibility: 'hidden' }} />
        )}
      </nav>

      {!agg && (
        <div class="sk-card" aria-busy="true" role="status">
          <span class="sr">Cargando tendencias…</span>
        </div>
      )}

      {agg && s && s.nights === 0 && s.avgHr == null && s.avgHrv == null && s.avgSpo2 == null && (
        <section class="card empty-progress">
          <Mascot mood="rest" name={getMascotName()} />
          <p>
            <strong>Sin noches en este periodo</strong>
          </p>
          <p class="muted">Cuando sincronices tu reloj o registres tu sueño, la tendencia aparece aquí.</p>
        </section>
      )}

      {agg && s && (s.nights > 0 || s.avgHr != null || s.avgHrv != null || s.avgSpo2 != null) && (
        <>
          <section class="card" aria-label="Resumen del periodo">
            <ul class="trend-stats">
              {s.nights > 0 && (
                <>
                  <li>
                    <span class="muted">Duración promedio</span>
                    <span class="num">{s.avgH != null ? formatHours(s.avgH) : '–'}</span>
                    {s.avgH != null && (
                      <Meter value={s.avgH} range={DURATION_RANGE} min={3} max={12} label="Duración promedio" />
                    )}
                  </li>
                  <li>
                    <span class="muted">Puntuación promedio</span>
                    <span class="num">
                      {s.avgScore ?? '–'}
                      {s.avgScore != null && <span class="muted"> · {SCORE_BAND_LABEL[scoreBand(s.avgScore)]}</span>}
                    </span>
                  </li>
                  <li>
                    <span class="muted">Te acuestas</span>
                    <span class="num">{s.avgBed ?? '–'}</span>
                  </li>
                  <li>
                    <span class="muted">Despiertas</span>
                    <span class="num">{s.avgWake ?? '–'}</span>
                  </li>
                </>
              )}
              {s.avgHr != null && (
                <li>
                  <span class="muted">FC en reposo promedio</span>
                  <span class="num">
                    {s.avgHr} <span class="muted">lpm</span>
                  </span>
                </li>
              )}
              {s.avgHrv != null && (
                <li>
                  <span class="muted">
                    <Jargon term="VFC">VFC promedio</Jargon>
                  </span>
                  <span class="num">
                    {s.avgHrv} <span class="muted">ms</span>
                  </span>
                </li>
              )}
              {s.avgSpo2 != null && (
                <li>
                  <span class="muted">SpO₂ promedio</span>
                  <span class="num">
                    {s.avgSpo2} <span class="muted">%</span>
                  </span>
                </li>
              )}
            </ul>
            {s.nights > 0 && (
              <p class="muted field-hint">
                {s.nights} {s.nights === 1 ? 'noche registrada' : 'noches registradas'} en el periodo.
              </p>
            )}
          </section>

          {s.nights > 0 && (
            <section class="card">
              <TrendBars
                title="Duración"
                view={view}
                max={12}
                target={DURATION_RANGE}
                fmt={formatHours}
                buckets={agg.buckets.map((b) => ({ key: b.key, value: b.sleep_h }))}
              />
              <p class="muted field-hint">La franja verde es la duración recomendada (7 a 9,5 h).</p>
            </section>
          )}

          {s.nights > 0 && (
            <section class="card">
              <TrendBars
                title="Puntuación"
                view={view}
                max={100}
                fmt={(v) => String(v)}
                bandOf={scoreBand}
                buckets={agg.buckets.map((b) => ({ key: b.key, value: b.score }))}
              />
            </section>
          )}

          {s.avgHr != null && (
            <section class="card" aria-label="Tendencia de FC en reposo">
              <TrendLine
                title="FC en reposo (lpm)"
                view={view}
                color="var(--alert)"
                fmt={(v) => `${v} lpm`}
                buckets={agg.buckets.map((b) => ({ key: b.key, value: b.hr }))}
              />
              <p class="muted field-hint">
                Una FC en reposo que baja con el tiempo suele reflejar mejor recuperación; que sube varios días
                seguidos, fatiga o estrés.
              </p>
            </section>
          )}

          {s.avgHrv != null && (
            <section class="card" aria-label="Tendencia de VFC">
              <TrendLine
                title="VFC (ms)"
                view={view}
                color="var(--lane)"
                fmt={(v) => `${v} ms`}
                buckets={agg.buckets.map((b) => ({ key: b.key, value: b.hrv }))}
              />
              <p class="muted field-hint">La VFC varía mucho entre personas: compara contigo, no con otros.</p>
            </section>
          )}

          {s.avgSpo2 != null && (
            <section class="card" aria-label="Tendencia de SpO₂">
              <TrendLine
                title="Oxígeno en sangre (%)"
                view={view}
                color="var(--night)"
                fmt={(v) => `${v} %`}
                buckets={agg.buckets.map((b) => ({ key: b.key, value: b.spo2 }))}
              />
              <p class="muted field-hint">
                Media de cada noche según tu reloj. Es una referencia de bienestar, no una medición médica.
              </p>
            </section>
          )}

          {totals && (
            <section class="card" aria-label="Fases promedio">
              <h2>Fases promedio</h2>
              <StageBar totals={totals} />
              <ul class="stage-grid">
                {STAGE_ORDER.map((k) => (
                  <li key={k} class="stage-card">
                    <span class={`stage-name stage-text-${k}`}>{STAGE_LABEL[k]}</span>
                    <span class="num stage-min">{formatHours(totals.stages[k].min / 60)}</span>
                    <span class="muted">{totals.stages[k].pct} % de la sesión</span>
                    <Meter
                      value={totals.stages[k].pct}
                      range={STAGE_RANGE[k]}
                      min={0}
                      max={k === 'light' ? 90 : 50}
                      label={`${STAGE_LABEL[k]} promedio`}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
