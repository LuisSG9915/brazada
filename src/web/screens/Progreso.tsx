import { useEffect, useState } from 'preact/hooks';
import { fmtWeight, weightOut, weightUnit } from '../../shared/units';
import { getUnits, paceToSwim, swimUnit } from '../units';
import { Jargon } from '../components/Jargon';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { todayLocal } from '../today';
import { getMascotName } from '../mascot-name';
import { Mascot } from '../components/Mascot';
import { WeekBars, dowLabel } from '../components/WeekBars';
import { IconDrop, IconSparkles, IconUtensils, IconWave, IconWifiOff } from '../components/Icons';
import {
  badgesFor,
  currentStreak,
  smoothWeights,
  tdeeStatusCopy,
  travesiaGoal,
  travesiaProgress,
  type Progress,
  type SwimSession,
} from '../../shared/progress';
import { MASCOT_GEAR, MASCOT_MAX_LEVEL, mascotFor } from '../../shared/mascot';
import { LevelProgress, Vestidor } from '../components/Vestidor';
import { notifyTali, PROGRESS_CACHE_KEY as CACHE_KEY, useTali } from '../tali';
import { StrengthCard } from '../components/Strength';
import { GoalsCard } from '../components/GoalsCard';
import { WeightForm, WEIGHT_EVENT, WEIGHT_REMOVED_EVENT, type WeightSaved } from '../components/WeightForm';
import { AdvancedMetrics } from '../components/AdvancedMetrics';
import { isDetailMode } from '../detail-mode';
import { isGentleMode } from '../gentle-mode';
import { TrainingWeekCard } from '../components/TrainingWeekCard';
import { TravesiaMap } from '../components/TravesiaMap';
import { PostalesCard } from '../components/PostalesCard';
import { cachedTrainingProfile } from '../training-profile';
import { TrendLine } from '../components/TrendLine';
import { formatShortDateEs } from '../../shared/dates';
import { fmtMmSs } from '../../shared/css';
import type { SwimAnalyticsReport } from '../../shared/swim-analytics';

const SWIM_ANALYTICS_CACHE_KEY = 'swim_analytics:last';

function isSwimAnalyticsReport(v: unknown): v is SwimAnalyticsReport {
  return Boolean(
    v &&
    typeof v === 'object' &&
    typeof (v as SwimAnalyticsReport).summary_es === 'string' &&
    typeof (v as SwimAnalyticsReport).sessions_analyzed === 'number' &&
    (v as SwimAnalyticsReport).passive_css != null,
  );
}
const BADGE_ICON: Record<string, typeof IconDrop> = {
  'first-meal': IconUtensils,
  'first-workout': IconWave,
  'workouts-10': IconWave,
  'swim-1k': IconDrop,
};

function WeightLine({ weights }: { weights: Progress['weights'] }) {
  if (weights.length === 1)
    return (
      <p>
        <strong class="num">{fmtWeight(weights[0].kg, getUnits())}</strong>{' '}
        <span class="muted">el {formatShortDateEs(weights[0].date)}. Con otro día registrado verás la tendencia.</span>
      </p>
    );
  if (weights.length < 2) return <p class="muted">Registra tu peso un par de veces y aquí verás la tendencia.</p>;
  const units = getUnits();
  const smooth = smoothWeights(weights);
  const kgs = smooth.map((p) => p.kg);
  const lo = Math.min(...kgs),
    hi = Math.max(...kgs),
    span = Math.max(hi - lo, 0.5);
  const W = 280,
    H = 80;
  const pts = smooth.map((p, i) => [(i / (smooth.length - 1)) * W, H - ((p.kg - lo) / span) * (H - 12) - 6] as const);
  const delta = Math.round((weights[weights.length - 1].kg - weights[0].kg) * 10) / 10;
  return (
    <figure class="weight-line">
      <figcaption>
        <span class="num weight-now">{fmtWeight(weights[weights.length - 1].kg, units)}</span>
        <span class="muted">
          {delta === 0
            ? 'igual que al inicio'
            : `${delta > 0 ? '+' : '−'}${weightOut(Math.abs(delta), units)} ${weightUnit(units)} desde ${formatShortDateEs(weights[0].date)}`}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Peso: de ${weightOut(weights[0].kg, units)} a ${fmtWeight(weights[weights.length - 1].kg, units)}`}
      >
        <polyline
          points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
          fill="none"
          stroke="var(--lane)"
          stroke-width="3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="5" fill="var(--float-deep)" />
      </svg>
    </figure>
  );
}

const pace = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function SwimEfficiency({ sessions }: { sessions: SwimSession[] }) {
  const buckets = (pick: (s: SwimSession) => number | null) =>
    sessions
      .map((s, i) => ({ key: s.date, value: pick(s), i }))
      // Dos nados el mismo día: se queda el último (la gráfica usa la fecha como clave).
      .filter((b) => sessions[b.i + 1]?.date !== b.key);
  return (
    <section class="card" aria-label="Eficiencia en el agua">
      <h2>Eficiencia en el agua</h2>
      <p class="muted">
        <Jargon term="SWOLF" /> y ritmo más bajos con la misma FC significan que nadas mejor.
      </p>
      <TrendLine
        title="SWOLF"
        view="week"
        buckets={buckets((s) => s.swolf)}
        fmt={(v) => String(v)}
        color="var(--lane)"
      />
      <TrendLine
        title={`Ritmo /100 ${swimUnit()} (s)`}
        view="week"
        buckets={buckets((s) => (s.pace_100_s == null ? null : paceToSwim(s.pace_100_s)))}
        fmt={pace}
        color="var(--float-deep)"
      />
      <TrendLine
        title="FC media"
        view="week"
        buckets={buckets((s) => s.avg_hr)}
        fmt={(v) => `${v} lpm`}
        color="var(--terra)"
      />
      <ul>
        {sessions
          .slice(-8)
          .reverse()
          .map((s, i) => (
            <li key={`${s.date}-${i}`} class="muted">
              {formatShortDateEs(s.date)}: SWOLF {s.swolf ?? '–'} ·{' '}
              {s.pace_100_s ? `${pace(paceToSwim(s.pace_100_s))}/100 ${swimUnit()}` : '–'} · {s.avg_hr ?? '–'} lpm
            </li>
          ))}
      </ul>
    </section>
  );
}

function StreakCalendar({ days }: { days: Progress['days'] }) {
  const today = days[days.length - 1].date;
  const pad = (new Date(`${days[0].date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return (
    <>
      <div class="cal-head" aria-hidden="true">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <ul class="cal">
        {Array.from({ length: pad }, (_, i) => (
          <li key={`p${i}`} class="cal-pad" aria-hidden="true" />
        ))}
        {days.map((d) => (
          <li
            key={d.date}
            class={`cal-day${d.meals > 0 ? ' on' : ''}${d.workouts > 0 ? ' work' : ''}${d.date === today ? ' today' : ''}`}
            aria-label={`${formatShortDateEs(d.date)} (${dowLabel(d.date)}): ${d.meals > 0 ? 'comidas registradas' : 'sin registro'}${d.workouts > 0 ? ', con entreno' : ''}`}
          />
        ))}
      </ul>
      <p class="cal-legend muted">
        <span class="cal-day on" aria-hidden="true" /> comidas <span class="cal-day on work" aria-hidden="true" /> con
        entreno
      </p>
    </>
  );
}

const DRIFT_LABEL: Record<string, string> = {
  negativo: 'split negativo',
  estable: 'ritmo estable',
  leve: 'deriva leve',
  alto: 'deriva alta',
};

function RitmoInvisible({ analytics, detail }: { analytics: SwimAnalyticsReport; detail: boolean }) {
  const { latest_efficiency: eff, latest_drift: drift, passive_css: css, comparison, zones } = analytics;
  const badge =
    detail && css.source === 'pasivo'
      ? 'CSS pasivo'
      : detail && comparison.efficiency_delta_pct != null && comparison.efficiency_delta_pct !== 0
        ? `${comparison.efficiency_delta_pct > 0 ? '+' : ''}${comparison.efficiency_delta_pct}% efic.`
        : null;

  return (
    <section class="card" aria-label="Ritmo Invisible">
      <div class="section-head">
        <h2>Ritmo Invisible</h2>
        {badge && <span class="count-pill">{badge}</span>}
      </div>
      <p>{analytics.summary_es}</p>
      {detail && (
        <ul class="muted">
          {eff?.aerobic_efficiency != null && (
            <li>
              Eficiencia aeróbica: <strong class="num">{eff.aerobic_efficiency.toFixed(4)}</strong> m/s·lpm
              {comparison.efficiency_delta_pct != null && (
                <>
                  {' '}
                  ({comparison.efficiency_delta_pct >= 0 ? '+' : ''}
                  {comparison.efficiency_delta_pct}% vs referencia)
                </>
              )}
            </li>
          )}
          {eff?.normalized_swolf != null && (
            <li>
              SWOLF normalizado: <strong class="num">{eff.normalized_swolf}</strong>
              {comparison.swolf_delta != null && (
                <>
                  {' '}
                  ({comparison.swolf_delta > 0 ? '+' : ''}
                  {comparison.swolf_delta})
                </>
              )}
            </li>
          )}
          {drift && (
            <li>
              Deriva intra-sesión ({formatShortDateEs(drift.date)}):{' '}
              <strong class="num">
                {drift.drift_s >= 0 ? '+' : ''}
                {Math.round(paceToSwim(drift.drift_s) * 10) / 10} s/100 {swimUnit()}
              </strong>{' '}
              ({drift.drift_pct >= 0 ? '+' : ''}
              {drift.drift_pct}% · {DRIFT_LABEL[drift.status] ?? drift.status})
            </li>
          )}
          {css.source === 'pasivo' && css.estimated_css_100_s != null && (
            <li>
              CSS pasivo estimado:{' '}
              <strong class="num">
                {fmtMmSs(Math.round(paceToSwim(css.estimated_css_100_s)))}/100 {swimUnit()}
              </strong>
              {css.confidence ? ` (confianza ${css.confidence}, ${css.sample_sets} series)` : ''}
            </li>
          )}
          {css.source === 'test' && css.effective_css_100_s != null && (
            <li>
              CSS de prueba:{' '}
              <strong class="num">
                {fmtMmSs(css.effective_css_100_s)}/100 {swimUnit()}
              </strong>
            </li>
          )}
          {zones && (
            <li>
              Zonas (% CSS): Rápido {fmtMmSs(zones.rapido)} · Umbral {fmtMmSs(zones.umbral)} · Aeróbico{' '}
              {fmtMmSs(zones.aerobico)} · Técnica {fmtMmSs(zones.tecnica)}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

export function Progreso() {
  const [data, setData] = useState<Progress | null>(null);
  const tali = useTali();
  const [dressing, setDressing] = useState(false);
  const [swimAnalytics, setSwimAnalytics] = useState<SwimAnalyticsReport | null>(null);
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  useEffect(() => {
    if (!data) return;
    const ids = [
      ...badgesFor(data)
        .filter((b) => b.earned)
        .map((b) => b.id),
      ...travesiaProgress(data.totals.swim_m).done.map((t) => `t:${t.id}`),
    ];
    void (async () => {
      const seen = (await localDb.meta.get('badges:seen'))?.value as string[] | undefined;
      // La primera visita solo toma nota: celebrar logros viejos no tiene sentido.
      if (seen && ids.some((id) => !seen.includes(id))) setCelebrate(true);
      await localDb.meta.put({ key: 'badges:seen', value: ids });
    })();
  }, [data]);

  useEffect(() => {
    let off = false;
    (async () => {
      const today = todayLocal();
      try {
        const p = await apiJson<Progress>(`/api/progress/${today}`);
        await localDb.meta.put({ key: CACHE_KEY, value: p });
        notifyTali();
        if (!off) setData(p);
      } catch {
        const cached = (await localDb.meta.get(CACHE_KEY))?.value as Progress | undefined;
        if (!off) {
          setData(cached ?? null);
          setOffline(true);
        }
      }
      try {
        const sa = await apiJson<unknown>(`/api/benchmarks/swim-analytics?today=${today}`);
        if (isSwimAnalyticsReport(sa)) {
          await localDb.meta.put({ key: SWIM_ANALYTICS_CACHE_KEY, value: sa });
          if (!off) setSwimAnalytics(sa);
        }
      } catch {
        const cachedSa = (await localDb.meta.get(SWIM_ANALYTICS_CACHE_KEY))?.value;
        if (!off && isSwimAnalyticsReport(cachedSa)) setSwimAnalytics(cachedSa);
      }
      if (!off) setLoaded(true);
    })();
    return () => {
      off = true;
    };
  }, []);

  // Peso recién guardado (aquí o desde +): se ve al momento, también sin señal.
  useEffect(() => {
    const on = (e: Event) => {
      const { date, kg } = (e as CustomEvent<WeightSaved>).detail;
      setData((cur) => {
        if (!cur) return cur;
        const weights = [...cur.weights.filter((w) => w.date !== date), { date, kg }].sort((a, b) =>
          a.date.localeCompare(b.date),
        );
        const next = { ...cur, weights };
        void localDb.meta.put({ key: CACHE_KEY, value: next }).catch(() => undefined);
        return next;
      });
    };
    const onRemoved = (e: Event) => {
      const { date } = (e as CustomEvent<{ date: string }>).detail;
      setData((cur) => {
        if (!cur) return cur;
        const next = { ...cur, weights: cur.weights.filter((w) => w.date !== date) };
        void localDb.meta.put({ key: CACHE_KEY, value: next }).catch(() => undefined);
        return next;
      });
    };
    window.addEventListener(WEIGHT_EVENT, on);
    window.addEventListener(WEIGHT_REMOVED_EVENT, onRemoved);
    return () => {
      window.removeEventListener(WEIGHT_EVENT, on);
      window.removeEventListener(WEIGHT_REMOVED_EVENT, onRemoved);
    };
  }, []);

  // La racha de Hoy enlaza a /progreso#racha: al cargar, lleva a la tarjeta y le pasa el foco
  // después de que el anunciador de rutas lo ponga en el h1.
  const ready = loaded && data !== null;
  useEffect(() => {
    if (!ready || location.hash !== '#racha') return;
    const timer = setTimeout(() => {
      const el = document.getElementById('racha');
      if (!el) return;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView?.({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [ready]);

  if (!loaded)
    return (
      <main aria-busy="true">
        <span class="sr">Cargando tu progreso…</span>
        <div class="sk-card" />
        <div class="sk-card" />
      </main>
    );
  if (!data) {
    return (
      <main>
        <header class="top">
          <h1>Progreso</h1>
        </header>
        <section class="card empty-progress">
          <Mascot mood="rest" />
          <p>
            <strong>Sin conexión</strong>
          </p>
          <p class="muted">Abre esta pantalla con señal una vez para guardar tu progreso.</p>
        </section>
        <TrainingWeekCard />
        <GoalsCard />
        <StrengthCard />
        <a class="card week-link" href="/progreso/musculatura">
          <strong>Tu musculatura</strong>
          <span class="muted">Mapa muscular por día, semana y mes →</span>
        </a>
        <a class="card week-link" href="/historial">
          <strong>Tu historial</strong>
          <span class="muted">Lo guardado en este teléfono →</span>
        </a>
      </main>
    );
  }

  const streak = currentStreak(data.days);
  const badges = badgesFor(data);
  const earned = badges.filter((b) => b.earned).length;
  const trav = travesiaProgress(data.totals.swim_m);
  const swims = data.totals.swim_m > 0 || Boolean(cachedTrainingProfile()?.activities.includes('natacion'));
  const weekStreak = data.totals.week_streak ?? 0;
  const gentle = isGentleMode();
  const tdeeCopy = data.tdee_status ? tdeeStatusCopy(data.tdee_status) : null;
  const mascot = tali.state ?? mascotFor(data.totals);
  return (
    <main>
      <header class="top">
        <h1>Progreso</h1>
      </header>
      {offline && (
        <p class="banner offline">
          <IconWifiOff size={18} />
          <span>
            {typeof navigator !== 'undefined' && navigator.onLine === false
              ? 'Sin conexión. Mostrando lo último guardado.'
              : 'No pudimos actualizar. Mostrando lo último guardado.'}
          </span>
        </p>
      )}

      <TrainingWeekCard version={data} />

      <section class="card" aria-label="Comida, últimos 7 días">
        <h2>Comida, últimos 7 días</h2>
        {!gentle && (
          <WeekBars
            title="Calorías"
            unit="kcal"
            days={data.days}
            pick={(d) => d.kcal}
            target={data.targets?.kcal ?? null}
            color="var(--lane)"
          />
        )}
        <WeekBars
          title="Proteína"
          unit="g"
          days={data.days}
          pick={(d) => d.protein_g}
          target={data.targets?.protein_g ?? null}
          color="var(--float-deep)"
        />
      </section>

      <section class="card" aria-label="Últimas 4 semanas">
        <h2>Últimas 4 semanas</h2>
        <StreakCalendar days={data.days} />
        <a class="link" href="/historial">
          Ver todo tu historial
        </a>
      </section>

      <GoalsCard version={data} />

      <nav class="progress-links" aria-label="Explora tu progreso">
        <a class="card week-link" href="/progreso/musculatura">
          <strong>Tu musculatura</strong>
          <span class="muted">Mapa muscular por día, semana y mes →</span>
        </a>
        <a class="card week-link" href="/revision">
          <strong>Tu semana</strong>
          <span class="muted">Revisión de los últimos 7 días →</span>
        </a>
        <a class="card week-link" href="/hallazgos">
          <strong>Lo que vemos en tus datos</strong>
          <span class="muted">Patrones de tu sueño, comidas y entrenos →</span>
        </a>
        <a class="card week-link" href="/plan">
          <strong>Tu plan de entrenamiento</strong>
          <span class="muted">Planes multi-semana y avance →</span>
        </a>
        <a class="card week-link" href="/historial">
          <strong>Tu historial</strong>
          <span class="muted">Peso, sueño, comida y entrenos desde el inicio →</span>
        </a>
      </nav>

      {!gentle && data.tdee_status && tdeeCopy && (
        <section class="card" aria-label="Calibración de calorías">
          <div class="section-head">
            <h2>Calibración de calorías</h2>
            <span class="count-pill">{tdeeCopy.badge}</span>
          </div>
          {data.tdee_status.tdee_kcal != null && (
            <p>
              <strong class="num">{data.tdee_status.tdee_kcal} kcal/día</strong>{' '}
              <span class="muted">gasto estimado</span>
            </p>
          )}
          <p class="muted">{tdeeCopy.detail}</p>
        </section>
      )}

      {!gentle && (
        <section class="card" aria-label="Peso">
          <h2>Peso</h2>
          <WeightLine weights={data.weights} />
          <WeightForm id="progress-weight" date={todayLocal()} />
        </section>
      )}

      <StrengthCard />

      {swims && (
        <section class="card" aria-label="Travesías">
          <h2>Travesías</h2>
          <p class="muted">
            Metas de distancia que completas con tus metros nadados. <Jargon term="Travesía">¿Cómo funciona?</Jargon>
          </p>
          <TravesiaMap swimM={data.totals.swim_m} />
          <p>
            <strong class="num">{(data.totals.swim_m / 1000).toFixed(1)} km</strong>{' '}
            <span class="muted">nadados en total</span>
          </p>
          {trav.next ? (
            <>
              <progress max={100} value={trav.pct} aria-label={trav.next.label} />
              <p class="muted">Siguiente meta: {travesiaGoal(trav.next)}</p>
            </>
          ) : (
            <p class="muted">¡Cruzaste todas las travesías!</p>
          )}
          {trav.done.length > 0 && (
            <ul class="travesia-done-list">
              {trav.done.map((t) => (
                <li key={t.id}>
                  ✓ {t.label} ({t.km} km)
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <PostalesCard totals={data.totals} />

      {swimAnalytics && swimAnalytics.sessions_analyzed > 0 && (
        <RitmoInvisible analytics={swimAnalytics} detail={isDetailMode()} />
      )}

      {isDetailMode() && (data.swim_sessions?.length ?? 0) > 0 && <SwimEfficiency sessions={data.swim_sessions!} />}

      <AdvancedMetrics />

      <section id="racha" class="card tali-card" tabIndex={-1} aria-label="Tali">
        <div class="section-head">
          <h2>{getMascotName()}</h2>
          <span class="count-pill">
            Nivel {mascot.level} de {MASCOT_MAX_LEVEL}
          </span>
        </div>
        <div class="mascot-level-top">
          <Mascot
            mood={gentle ? 'happy' : celebrate ? 'celebrating' : streak >= 3 ? 'happy' : streak > 0 ? 'swim' : 'rest'}
            size={72}
            name={getMascotName()}
          />
          {!gentle && (
            <div role="group" aria-label="Racha">
              <span class="num streak-num">{streak}</span>
              <span class="streak-unit">{streak === 1 ? 'día seguido' : 'días seguidos'}</span>
              <p class="muted">
                {streak === 0
                  ? 'Registra una comida hoy para empezar tu racha.'
                  : '¡Sigue así! Cada comida registrada cuenta.'}
              </p>
              {weekStreak > 0 && (
                <p>
                  <strong class="num">{weekStreak}</strong>{' '}
                  {weekStreak === 1 ? 'semana constante' : 'semanas constantes'} con comidas (5 de 7 días)
                </p>
              )}
            </div>
          )}
        </div>
        <div
          class="mascot-level-info"
          role="group"
          aria-label={`Nivel ${mascot.level} de ${MASCOT_MAX_LEVEL}: ${mascot.name}`}
        >
          <h3>{mascot.name}</h3>
          <LevelProgress state={mascot} />
          {mascot.nextGear.length > 0 && (
            <p class="muted">
              En el siguiente nivel:{' '}
              {mascot.nextGear.map((g) => MASCOT_GEAR.find((x) => x.gear === g)!.label.toLowerCase()).join(' y ')}.
            </p>
          )}
          <p class="muted">
            <Jargon term="Niveles de Tali">¿Cómo sube de nivel?</Jargon>
          </p>
        </div>
        <button type="button" class="btn full" onClick={() => setDressing(true)}>
          Abrir vestidor
        </button>
        <h3>
          Insignias{' '}
          <span class="count-pill">
            {earned}/{badges.length}
          </span>
        </h3>
        <ul class="badges">
          {badges.map((b) => {
            const Icon = BADGE_ICON[b.id] ?? IconSparkles;
            return (
              <li
                key={b.id}
                class={b.earned ? 'badge earned' : 'badge'}
                aria-label={`${b.label}: ${b.earned ? 'lograda' : b.hint}`}
              >
                <span class="badge-ico">
                  <Icon size={22} />
                </span>
                <span class="badge-name">{b.label}</span>
              </li>
            );
          })}
        </ul>
      </section>
      <Vestidor open={dressing} onClose={() => setDressing(false)} />
    </main>
  );
}
