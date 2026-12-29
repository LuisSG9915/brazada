import { useEffect, useState } from 'preact/hooks';
import { Jargon } from '../components/Jargon';
import { useLocation } from 'preact-iso';
import { navigateBack } from '../back';
import { localDb } from '../db/local';
import { todayLocal, queryDate } from '../today';
import { addDays, weekOf, formatShortDateEs } from '../../shared/dates';
import {
  formatHours,
  parseSleepStages,
  stageTotals,
  scoreWithHistory,
  scoreAll,
  STAGE_ORDER,
  STAGE_LABEL,
  STAGE_RANGE,
  DURATION_RANGE,
  personalRange,
  type NightRow,
} from '../../shared/sleep';
import { Mascot } from '../components/Mascot';
import { Hipnograma, StageBar } from '../components/Hipnograma';
import { SleepScoreCard } from '../components/SleepScore';
import { Meter } from '../components/Meter';
import { WeekNights } from '../components/WeekNights';
import { SuenoTendencias } from './SuenoTendencias';
import type { TrendView } from '../../shared/sleep-trends';
import { getMascotName } from '../mascot-name';
import { IconBack, IconChevronLeft, IconChevronRight, IconMoon } from '../components/Icons';

type Night = {
  sleep_h: number | null;
  bed_time: string | null;
  wake_time: string | null;
  awakenings: number | null;
  sleep_stages: unknown;
  resting_hr: number | null;
  hrv_ms: number | null;
  spo2_pct: number | null;
};

const TABS: { param: string | null; view: TrendView | null; label: string }[] = [
  { param: null, view: null, label: 'Día' },
  { param: 'semana', view: 'week', label: 'Semana' },
  { param: 'mes', view: 'month', label: 'Mes' },
  { param: 'ano', view: 'year', label: 'Año' },
];
const queryTab = () => {
  const p = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('view');
  return TABS.find((t) => t.param === p) ?? TABS[0];
};

const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

export function Sueno() {
  const { route } = useLocation();
  const today = todayLocal();
  const date = queryDate() ?? today;
  const [night, setNight] = useState<Night | null | undefined>(undefined);
  const [history, setHistory] = useState<NightRow[]>([]);
  const [vitals, setVitals] = useState<{ date: string; hr: number | null; hrv: number | null }[]>([]);

  useEffect(() => {
    let alive = true;
    setNight(undefined);
    localDb
      .table('wellness')
      .get(date)
      .then((r) => {
        if (!alive) return;
        setNight(
          r && !r.deleted_at
            ? {
                sleep_h: num(r.sleep_h),
                bed_time: (r.bed_time as string) ?? null,
                wake_time: (r.wake_time as string) ?? null,
                awakenings: num(r.awakenings),
                sleep_stages: r.sleep_stages,
                resting_hr: num(r.resting_hr),
                hrv_ms: num(r.hrv_ms),
                spo2_pct: num(r.spo2_pct),
              }
            : null,
        );
      });
    // 30 noches previas (regularidad y promedio) y hasta 6 días después (para completar la semana mostrada).
    localDb
      .table('wellness')
      .where('local_date')
      .between(addDays(date, -30), addDays(date, 6), true, true)
      .toArray()
      .then((rows) => {
        if (!alive) return;
        setHistory(
          rows
            .filter((r) => !r.deleted_at && r.sleep_h != null)
            .map((r) => ({
              date: String(r.local_date),
              sleep_h: num(r.sleep_h),
              bed_time: (r.bed_time as string) ?? null,
              stages: parseSleepStages(r.sleep_stages),
            })),
        );
        setVitals(
          rows
            .filter((r) => !r.deleted_at)
            .map((r) => ({ date: String(r.local_date), hr: num(r.resting_hr), hrv: num(r.hrv_ms) })),
        );
      });
    return () => {
      alive = false;
    };
  }, [date]);

  const segs = night ? parseSleepStages(night.sleep_stages) : [];
  const totals = segs.length ? stageTotals(segs) : null;
  const hasSleep = night?.sleep_h != null;
  // Línea base personal de FC en reposo y VFC: noches previas del rango, sin la actual.
  const prevVitals = vitals.filter((v) => v.date < date);
  const hrRange = personalRange(prevVitals.map((v) => v.hr));
  const hrvRange = personalRange(prevVitals.map((v) => v.hrv));
  const allScores = scoreAll(history);
  const week = weekOf(date).map((d) => ({
    date: d,
    sleep_h: history.find((r) => r.date === d)?.sleep_h ?? null,
    score: allScores[d] ?? null,
  }));
  const scored = totals ? scoreWithHistory(history, date) : null;
  const prev = `/sueno?date=${addDays(date, -1)}`,
    next = `/sueno?date=${addDays(date, 1)}`;
  const backHref = date !== today ? `/?date=${date}` : '/';
  const replaceNav = (href: string) => (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    route?.(href, true);
  };

  const tab = queryTab();
  const head = (
    <>
      <header class="subbar">
        <a
          class="back-btn"
          href={backHref}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack(backHref);
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Sueño</h1>
        </div>
      </header>
      <nav class="sleep-tabs" aria-label="Vista">
        {TABS.map((t) => {
          const tabHref = t.param ? `/sueno?view=${t.param}&date=${date}` : `/sueno?date=${date}`;
          return (
            <a key={t.label} href={tabHref} onClick={replaceNav(tabHref)} aria-current={t === tab ? 'page' : undefined}>
              {t.label}
            </a>
          );
        })}
      </nav>
    </>
  );

  if (tab.view)
    return (
      <main class="screen-enter sleep-screen">
        {head}
        <SuenoTendencias view={tab.view} date={date} />
      </main>
    );

  return (
    <main class="screen-enter sleep-screen">
      {head}

      <nav class="day-nav" aria-label="Cambiar de noche">
        <a class="back-btn" href={prev} aria-label="Noche anterior" onClick={replaceNav(prev)}>
          <IconChevronLeft size={20} />
        </a>
        <strong>{date === today ? 'Anoche' : formatShortDateEs(date)}</strong>
        {date < today ? (
          <a class="back-btn" href={next} aria-label="Noche siguiente" onClick={replaceNav(next)}>
            <IconChevronRight size={20} />
          </a>
        ) : (
          <span class="back-btn" aria-hidden="true" style={{ visibility: 'hidden' }} />
        )}
      </nav>

      {night === undefined && (
        <div class="sk-card" aria-busy="true" role="status">
          <span class="sr">Cargando sueño…</span>
        </div>
      )}

      {night !== undefined && !hasSleep && (
        <section class="card empty-progress">
          <Mascot mood="rest" name={getMascotName()} />
          <p>
            <strong>Sin datos de sueño</strong>
          </p>
          <p class="muted">
            No hay sueño registrado esta noche. Anótalo en el check-in o conecta tu reloj en Perfil → Salud.
          </p>
          <a class="btn primary" href={`/checkin?detalle=1${date === today ? '' : `&date=${date}`}`}>
            Anotar mi sueño
          </a>
        </section>
      )}

      {hasSleep && night && (
        <>
          <section class="card sleep-hero" aria-label="Resumen de la noche">
            <span class="sleep-icon">
              <IconMoon size={18} />
            </span>
            <div>
              <p class="sleep-total-big num">{formatHours(night.sleep_h!)}</p>
              <p class="muted">
                {night.bed_time && night.wake_time ? (
                  <>
                    {night.bed_time} → {night.wake_time}
                  </>
                ) : (
                  'Hora no registrada'
                )}
                {night.awakenings != null ? (
                  <>
                    {' '}
                    · {night.awakenings} {night.awakenings === 1 ? 'despertar' : 'despertares'}
                  </>
                ) : null}
              </p>
              <Meter value={night.sleep_h!} range={DURATION_RANGE} min={3} max={12} label="Duración del sueño" />
            </div>
          </section>

          {totals ? (
            <>
              {scored?.current && <SleepScoreCard result={scored.current} avg={scored.avg} />}
              <section class="card" aria-label="Hipnograma">
                <Hipnograma segments={segs} />
              </section>
              <section class="card" aria-label="Análisis de etapas">
                <h2>Análisis de etapas</h2>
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
                        label={STAGE_LABEL[k]}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            <section class="card">
              <p class="muted">
                Tu reloj no envió las fases de esta noche. Con una sincronización nueva de Health Connect aparecerán
                aquí.
              </p>
            </section>
          )}

          {(night.resting_hr != null || night.hrv_ms != null || night.spo2_pct != null) && (
            <section class="card sleep-vitals" aria-label="Pulso, VFC y oxígeno">
              {night.resting_hr != null && (
                <div>
                  <p>
                    <span class="muted">FC en reposo</span> <span class="num">{night.resting_hr}</span> lpm
                  </p>
                  {hrRange && (
                    <Meter
                      value={night.resting_hr}
                      range={hrRange}
                      min={hrRange.low - (hrRange.high - hrRange.low)}
                      max={hrRange.high + (hrRange.high - hrRange.low)}
                      label="FC en reposo"
                    />
                  )}
                </div>
              )}
              {night.hrv_ms != null && (
                <div>
                  <p>
                    <span class="muted">
                      <Jargon term="VFC" />
                    </span>{' '}
                    <span class="num">{night.hrv_ms}</span> ms
                  </p>
                  {hrvRange && (
                    <Meter
                      value={night.hrv_ms}
                      range={hrvRange}
                      min={hrvRange.low - (hrvRange.high - hrvRange.low)}
                      max={hrvRange.high + (hrvRange.high - hrvRange.low)}
                      label="VFC"
                    />
                  )}
                </div>
              )}
              {night.spo2_pct != null && (
                <div>
                  <p>
                    <span class="muted">Oxígeno en sangre (SpO₂)</span> <span class="num">{night.spo2_pct}</span> %{' '}
                    <span class="muted">media de la noche</span>
                  </p>
                </div>
              )}
              {(hrRange || hrvRange) && (
                <p class="muted field-hint">Comparado con tu propio promedio de las últimas noches.</p>
              )}
            </section>
          )}
        </>
      )}

      {night !== undefined && <WeekNights nights={week} selected={date} today={today} />}

      <a
        class="card week-link night-invite"
        href={`/sonidos-dormir?desde=sueno${date === today ? '' : `&date=${date}`}`}
      >
        <strong>Sonidos para dormir</strong>
        <span class="muted">Ruido, olas o lluvia que se apagan solos →</span>
      </a>
    </main>
  );
}
