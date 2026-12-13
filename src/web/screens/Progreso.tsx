import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { todayLocal } from '../today';
import { getMascotName } from '../mascot-name';
import { Mascot } from '../components/Mascot';
import { WeekBars, dowLabel } from '../components/WeekBars';
import { IconDrop, IconSparkles, IconUtensils, IconWave, IconWifiOff } from '../components/Icons';
import { badgesFor, currentStreak, smoothWeights, tdeeStatusCopy, type Progress } from '../../shared/progress';
import { formatShortDateEs } from '../../shared/dates';

const CACHE_KEY = 'progress:last';
const BADGE_ICON: Record<string, typeof IconDrop> = {
  'first-meal': IconUtensils, 'first-workout': IconWave, 'workouts-10': IconWave, 'swim-1k': IconDrop,
};

function WeightLine({ weights }: { weights: Progress['weights'] }) {
  if (weights.length < 2) return <p class="muted">Registra tu peso un par de veces y aquí verás la tendencia.</p>;
  const smooth = smoothWeights(weights);
  const kgs = smooth.map((p) => p.kg);
  const lo = Math.min(...kgs), hi = Math.max(...kgs), span = Math.max(hi - lo, 0.5);
  const W = 280, H = 80;
  const pts = smooth.map((p, i) => [(i / (smooth.length - 1)) * W, H - ((p.kg - lo) / span) * (H - 12) - 6] as const);
  const delta = Math.round((weights[weights.length - 1].kg - weights[0].kg) * 10) / 10;
  return (
    <figure class="weight-line">
      <figcaption>
        <span class="num weight-now">{weights[weights.length - 1].kg} kg</span>
        <span class="muted">{delta === 0 ? 'igual que al inicio' : `${delta > 0 ? '+' : '−'}${Math.abs(delta)} kg desde ${formatShortDateEs(weights[0].date)}`}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Peso: de ${weights[0].kg} a ${weights[weights.length - 1].kg} kg`}>
        <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} fill="none" stroke="var(--lane)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="5" fill="var(--float-deep)" />
      </svg>
    </figure>
  );
}

function StreakCalendar({ days }: { days: Progress['days'] }) {
  const today = days[days.length - 1].date;
  const pad = (new Date(`${days[0].date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return (
    <>
      <div class="cal-head" aria-hidden="true">{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i}>{d}</span>)}</div>
      <ul class="cal">
        {Array.from({ length: pad }, (_, i) => <li key={`p${i}`} class="cal-pad" aria-hidden="true" />)}
        {days.map((d) => (
          <li key={d.date} class={`cal-day${d.meals > 0 ? ' on' : ''}${d.workouts > 0 ? ' work' : ''}${d.date === today ? ' today' : ''}`}
            aria-label={`${formatShortDateEs(d.date)} (${dowLabel(d.date)}): ${d.meals > 0 ? 'comidas registradas' : 'sin registro'}${d.workouts > 0 ? ', con entreno' : ''}`} />
        ))}
      </ul>
      <p class="cal-legend muted"><span class="cal-day on" aria-hidden="true" /> comidas <span class="cal-day on work" aria-hidden="true" /> con entreno</p>
    </>
  );
}

export function Progreso() {
  const [data, setData] = useState<Progress | null>(null);
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const p = await apiJson<Progress>(`/api/progress/${todayLocal()}`);
        await localDb.meta.put({ key: CACHE_KEY, value: p });
        if (!off) setData(p);
      } catch {
        const cached = (await localDb.meta.get(CACHE_KEY))?.value as Progress | undefined;
        if (!off) { setData(cached ?? null); setOffline(true); }
      }
      if (!off) setLoaded(true);
    })();
    return () => { off = true; };
  }, []);

  if (!loaded) return <main aria-busy="true"><span class="sr">Cargando tu progreso…</span><div class="sk-card" /><div class="sk-card" /></main>;
  if (!data) {
    return (
      <main>
        <header class="top"><h1>Progreso</h1></header>
        <section class="card empty-progress"><Mascot mood="rest" /><p><strong>Sin conexión</strong></p><p class="muted">Abre esta pantalla con señal una vez para guardar tu progreso.</p></section>
      </main>
    );
  }

  const streak = currentStreak(data.days);
  const badges = badgesFor(data);
  const earned = badges.filter((b) => b.earned).length;
  const tdeeCopy = data.tdee_status ? tdeeStatusCopy(data.tdee_status) : null;
  return (
    <main>
      <header class="top"><h1>Progreso</h1></header>
      {offline && <p class="banner offline"><IconWifiOff size={18} /><span>Sin conexión. Mostrando lo último guardado.</span></p>}

      <section class="card streak-card" aria-label="Racha">
        <Mascot mood={streak >= 3 ? 'happy' : streak > 0 ? 'swim' : 'rest'} size={72} name={getMascotName()} />
        <div>
          <span class="num streak-num">{streak}</span>
          <span class="streak-unit">{streak === 1 ? 'día seguido' : 'días seguidos'}</span>
          <p class="muted">{streak === 0 ? 'Registra una comida hoy para empezar tu racha.' : '¡Sigue así! Cada comida registrada cuenta.'}</p>
        </div>
      </section>

      <section class="card" aria-label="Últimas 4 semanas">
        <h2>Últimas 4 semanas</h2>
        <StreakCalendar days={data.days} />
      </section>

      <a class="card week-link" href="/revision"><strong>Tu semana</strong><span class="muted">Revisión de los últimos 7 días →</span></a>
      <a class="card week-link" href="/hallazgos"><strong>Lo que vemos en tus datos</strong><span class="muted">Patrones de tu sueño, comidas y entrenos →</span></a>

      <section class="card" aria-label="Esta semana">
        <h2>Esta semana</h2>
        <WeekBars title="Calorías" unit="kcal" days={data.days} pick={(d) => d.kcal} target={data.targets?.kcal ?? null} color="var(--lane)" />
        <WeekBars title="Proteína" unit="g" days={data.days} pick={(d) => d.protein_g} target={data.targets?.protein_g ?? null} color="var(--float-deep)" />
      </section>

      {data.tdee_status && tdeeCopy && (
        <section class="card" aria-label="Calibración de calorías">
          <div class="section-head">
            <h2>Calibración de calorías</h2>
            <span class="count-pill">{tdeeCopy.badge}</span>
          </div>
          {data.tdee_status.tdee_kcal != null && (
            <p><strong class="num">{data.tdee_status.tdee_kcal} kcal/día</strong> <span class="muted">gasto estimado</span></p>
          )}
          <p class="muted">{tdeeCopy.detail}</p>
        </section>
      )}

      <section class="card" aria-label="Peso">
        <h2>Peso</h2>
        <WeightLine weights={data.weights} />
      </section>

      <section class="card" aria-label="Insignias">
        <h2>Insignias <span class="count-pill">{earned}/{badges.length}</span></h2>
        <ul class="badges">
          {badges.map((b) => {
            const Icon = BADGE_ICON[b.id] ?? IconSparkles;
            return (
              <li key={b.id} class={b.earned ? 'badge earned' : 'badge'} aria-label={`${b.label}: ${b.earned ? 'lograda' : b.hint}`}>
                <span class="badge-ico"><Icon size={22} /></span>
                <span class="badge-name">{b.label}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
