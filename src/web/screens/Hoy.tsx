import { useEffect, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { apiJson } from '../api';
import { cachedTrainingProfile, fetchFreshTrainingProfile, fetchTrainingProfile } from '../training-profile';
import { planForDate, type TrainingProfile } from '../../shared/training-profile';
import { localDb, save, remove, getRejected, clearRejected, type RejectedEntry } from '../db/local';
import { syncNow } from '../db/sync';
import { MacroBar } from '../components/MacroBar';
import {
  IconAlert,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDrop,
  IconMoon,
  IconSparkles,
  IconUser,
  IconUtensils,
  IconWave,
  IconWifiOff,
} from '../components/Icons';
import { newId } from '../../shared/ids';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { sumNutrients, type Nutrients } from '../../shared/nutrition';
import { queryDate, todayLocal } from '../today';
import { formatHours } from '../../shared/sleep';
import { SLOT_LABEL, type Slot } from '../slots';
import { ACTIVITY_LABEL, DEVICE_COLS, ZONE_LABELS, deviceMetricItems, parseZones, type DeviceMetrics } from '../../shared/workout-metrics';

type MealSummary = { id: string; slot: string; eaten_at: string; photo_key: string | null; kcal: number; protein_g: number; items: string[] };
type WaterLog = { id: string; ml: number; logged_at: string };
type Day = {
  date: string; consumed: Nutrients; water_ml: number;
  water_logs?: WaterLog[];
  targets: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number } | null;
  remaining: { kcal: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  reason?: string; avg7: { kcal: number; protein_g: number };
  wellness: { hooper: number | null; sleep_h: number | null; sleep_quality?: number | null } | null;
  meals?: MealSummary[];
  workouts?: ({ id: string; kind: string; stroke?: string | null; duration_min: number; rpe: number | null; kcal_net: number | null; distance_m?: number | null } & DeviceMetrics)[];
  workout_suggestion?: { id: string; kind: 'swim' | 'gym' | 'rest' | 'walk' | 'coach'; title: string; summary: string; accepted: number | null } | null;
};

const KIND: Record<string, string> = { swim: 'Natación', gym: 'Ejercicios', other: 'Entreno' };
const PLAN_LABEL: Record<string, string> = { natacion: 'natación', gimnasio: 'gimnasio', casa: 'en casa', caminata: 'caminata' };
const PLAN_WORKOUT: Record<string, string> = { natacion: 'natacion', gimnasio: 'fuerza', casa: 'casa', caminata: 'caminata' };
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Sin red: suma lo guardado en el teléfono y reutiliza las últimas metas conocidas del día. */
async function localDay(date: string): Promise<Day> {
  const rawMeals = (await localDb.table('meal').where('local_date').equals(date).toArray()).filter((m) => !m.deleted_at);
  const mealIds = new Set(rawMeals.map((m) => m.id));
  const rawItems = (await localDb.table('meal_item').toArray()).filter((i) => mealIds.has(i.meal_id) && !i.deleted_at);
  const foodMap = new Map((await localDb.foods.toArray()).map((f) => [f.id, String(f.name_es)]));
  const recMap = new Map((await localDb.table('recipe').toArray()).map((r) => [r.id, String(r.name)]));

  const meals: MealSummary[] = rawMeals
    .sort((a, b) => String(a.eaten_at).localeCompare(String(b.eaten_at)))
    .map((m) => {
      const its = rawItems.filter((i) => i.meal_id === m.id);
      return {
        id: String(m.id),
        slot: String(m.slot),
        eaten_at: String(m.eaten_at),
        photo_key: (m.photo_key as string | null) ?? null,
        kcal: Math.round(its.reduce((s, i) => s + Number(i.kcal ?? 0), 0)),
        protein_g: round1(its.reduce((s, i) => s + Number(i.protein_g ?? 0), 0)),
        items: its.map((i) => foodMap.get(String(i.food_id)) ?? recMap.get(String(i.recipe_id)) ?? 'Alimento'),
      };
    });

  const waterRows = (await localDb.table('water_log').where('local_date').equals(date).toArray())
    .filter((w) => !w.deleted_at)
    .sort((a, b) => String(a.logged_at).localeCompare(String(b.logged_at)))
    .map((w) => ({ id: String(w.id), ml: Number(w.ml), logged_at: String(w.logged_at) }));

  const workouts = (await localDb.table('workout').where('local_date').equals(date).toArray())
    .filter((w) => !w.deleted_at)
    .map((w) => ({
      id: String(w.id),
      kind: String(w.kind),
      stroke: w.stroke == null ? null : String(w.stroke),
      duration_min: Number(w.duration_min),
      rpe: w.rpe == null ? null : Number(w.rpe),
      kcal_net: w.kcal_net == null ? null : Number(w.kcal_net),
      distance_m: w.distance_m == null ? null : Number(w.distance_m),
      ...Object.fromEntries(DEVICE_COLS.map((c) => [c, w[c] ?? null])) as DeviceMetrics,
    }));

  const localWellness = await localDb.table('wellness').get(date);
  const cached = (await localDb.meta.get(`day:${date}`))?.value as Day | undefined;
  const cachedSugg = (await localDb.meta.get(`day_suggestion:${date}`))?.value as Day['workout_suggestion'] | undefined;
  const wellness = localWellness && !localWellness.deleted_at
    ? {
        hooper: localWellness.hooper == null ? null : Number(localWellness.hooper),
        sleep_h: localWellness.sleep_h == null ? null : Number(localWellness.sleep_h),
        sleep_quality: localWellness.sleep_quality == null ? null : Number(localWellness.sleep_quality),
      }
    : (cached?.wellness ?? null);

  const consumed = sumNutrients(rawItems as unknown as Nutrients[]);
  const targets = cached?.targets ?? null;
  const remaining = targets && {
    kcal: targets.kcal - consumed.kcal, protein_g: targets.protein_g - consumed.protein_g,
    carbs_g: targets.carbs_g - consumed.carbs_g, fat_g: targets.fat_g - consumed.fat_g,
  };
  return {
    date, consumed, targets, remaining,
    water_ml: waterRows.reduce((s, w) => s + w.ml, 0),
    water_logs: waterRows,
    meals,
    workouts,
    avg7: cached?.avg7 ?? { kcal: 0, protein_g: 0 },
    wellness,
    workout_suggestion: cachedSugg ?? cached?.workout_suggestion ?? null,
  };
}

function gap(rem: number, unit: string, what: string) {
  const r = Math.round(rem);
  return r > 0 ? `Faltan ${r} ${unit}${what}` : `Meta de ${what.replace(/^ de /, '') || unit} cumplida (+${-r} ${unit})`;
}

export function Hoy() {
  const { route } = useLocation();
  const today = todayLocal();
  const [date, setDate] = useState(() => queryDate() ?? today);
  const [navDir, setNavDir] = useState<-1 | 0 | 1>(0);
  const [day, setDay] = useState<Day | null>(null);
  const [tp, setTp] = useState<TrainingProfile | null>(() => cachedTrainingProfile());
  const [offline, setOffline] = useState(false);
  const [rejected, setRejected] = useState<RejectedEntry[]>([]);
  const [waterPulse, setWaterPulse] = useState(false);
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function load(targetDate = date) {
    try {
      await syncNow().catch(() => undefined);
      const d = await apiJson<Day>(`/api/day/${targetDate}`);
      await localDb.meta.put({ key: `day:${targetDate}`, value: d });
      setDay(d); setOffline(false);
    } catch {
      setDay(await localDay(targetDate)); setOffline(true);
    }
    setRejected(await getRejected());
  }
  useEffect(() => { void load(date); }, [date]);
  useEffect(() => {
    let off = false;
    void fetchFreshTrainingProfile().then((p) => {
      if (off) return;
      if (p?.onboarding_state === 'pending') route?.('/bienvenida', true);
      else if (p) setTp(p);
      else void fetchTrainingProfile().then((c) => { if (!off && c) setTp(c); }).catch(() => undefined);
    }).catch(() => undefined);
    return () => { off = true; };
  }, []);
  useEffect(() => () => { if (pulseTimer.current) clearTimeout(pulseTimer.current); }, []);

  function stepDate(delta: -1 | 1) {
    setNavDir(delta);
    setDate((d) => addDays(d, delta));
  }

  async function addWater() {
    const id = newId();
    const logged_at = new Date().toISOString();
    setWaterPulse(true);
    if (pulseTimer.current) clearTimeout(pulseTimer.current);
    pulseTimer.current = setTimeout(() => setWaterPulse(false), 900);
    await save('water_log', { id, ml: 250, logged_at, local_date: date });
    setDay((d) => d && {
      ...d,
      water_ml: d.water_ml + 250,
      water_logs: [...(d.water_logs ?? []), { id, ml: 250, logged_at }],
    });
  }

  async function undoWater(id: string) {
    await remove('water_log', id);
    await syncNow().catch(() => undefined);
    await load(date);
  }

  async function deleteMeal(id: string) {
    await remove('meal', id);
    await syncNow().catch(() => undefined);
    await load(date);
  }

  async function deleteWorkout(id: string) {
    await remove('workout', id);
    await syncNow().catch(() => undefined);
    await load(date);
  }

  const suffix = date !== today ? `?date=${date}` : '';
  const heading = date === today ? 'Hoy' : date === addDays(today, -1) ? 'Ayer' : formatShortDateEs(date);

  if (!day) {
    return (
      <main aria-busy="true">
        <span class="sr">Cargando el día…</span>
        <div class="skeleton-stack" aria-hidden="true">
          <div class="sk-card sm" />
          <div class="sk-card" />
          <div class="sk-card" />
        </div>
      </main>
    );
  }
  const t = day.targets;
  const plan = tp && tp.activities.length > 0 ? planForDate(tp, date) : null;
  const planDone = !!plan && plan.activity !== 'descanso'
    && !!day.workouts?.some((w) => w.activity === PLAN_WORKOUT[plan.activity]);
  const planText = plan
    ? plan.activity === 'descanso'
      ? `${heading}: descanso`
      : `${heading}: ${PLAN_LABEL[plan.activity]}${plan.coach ? ' · con entrenador' : ''} · ${plan.minutes} min`
    : '';
  const lastWater = day.water_logs && day.water_logs.length > 0 ? day.water_logs[day.water_logs.length - 1] : null;
  const stageClass = navDir === -1 ? 'day-stage dir-prev' : navDir === 1 ? 'day-stage dir-next' : 'day-stage screen-enter';

  return (
    <main>
      <header class="top">
        <div class="date-nav">
          <button type="button" class="icon-btn" aria-label="Día anterior" onClick={() => stepDate(-1)}>
            <IconChevronLeft size={20} />
          </button>
          <h1>{heading}</h1>
          <button type="button" class="icon-btn" aria-label="Día siguiente" disabled={date >= today} onClick={() => stepDate(1)}>
            <IconChevronRight size={20} />
          </button>
        </div>
        <a class="profile-pill" href="/perfil">
          <IconUser size={16} />
          <span>Perfil</span>
        </a>
      </header>

      <div key={date} class={stageClass}>
        {offline && (
          <p class="banner offline">
            <IconWifiOff size={18} />
            <span>Sin conexión. Mostrando lo guardado en el teléfono; se sincroniza al volver la señal.</span>
          </p>
        )}
        {rejected.length > 0 && (
          <div class="banner banner-alert" role="alert">
            <div class="banner-lead">
              <span class="banner-icon"><IconAlert size={18} /></span>
              <p>{rejected.length === 1 ? '1 registro no se pudo guardar' : `${rejected.length} registros no se pudieron guardar`} en el servidor
                ({[...new Set(rejected.map((r) => r.reason))].join(', ')}). Revisa los datos y vuelve a capturarlos.</p>
            </div>
            <button type="button" class="btn" onClick={async () => { await clearRejected(); setRejected([]); }}>Entendido</button>
          </div>
        )}
        {!day.wellness && (
          <a class="banner banner-cta" href={`/checkin${suffix}`}>
            <span class="banner-lead">
              <span class="banner-icon"><IconMoon size={17} /></span>
              <span>Check-in matutino: sueño, fatiga y dolor en 20 segundos</span>
            </span>
            <IconChevronRight size={18} />
          </a>
        )}
        {day.wellness?.sleep_h != null && (
          <div class="card sleep-card">
            <span class="sleep-icon"><IconMoon size={18} /></span>
            <p class="sleep-line">Anoche dormiste <span class="num">{formatHours(day.wellness.sleep_h)}</span>
              {day.wellness.sleep_quality ? <span class="muted"> · calidad {day.wellness.sleep_quality} de 7 (1 = muy bien)</span> : null}</p>
          </div>
        )}
        {!t && (
          <a class="banner banner-cta" href="/perfil">
            <span class="banner-lead">
              <span class="banner-icon"><IconUser size={17} /></span>
              <span>Completa tu perfil para calcular tus metas</span>
            </span>
            <IconChevronRight size={18} />
          </a>
        )}

        <section class="card hero-card" aria-label="Metas principales">
          <div class="macro-block">
            <MacroBar label="Calorías" unit="kcal" consumed={day.consumed.kcal} target={t?.kcal ?? null} />
            {day.remaining && (
              <p class={day.remaining.kcal <= 0 ? 'gap-note done' : 'gap-note'}>
                {day.remaining.kcal <= 0 && <IconCheck size={14} />}
                <span>{gap(day.remaining.kcal, 'kcal', '')}</span>
              </p>
            )}
          </div>
          <div class="macro-block">
            <MacroBar label="Proteína" unit="g" consumed={day.consumed.protein_g} target={t?.protein_g ?? null} />
            {day.remaining && (
              <p class={day.remaining.protein_g <= 0 ? 'gap-note done' : 'gap-note'}>
                {day.remaining.protein_g <= 0 && <IconCheck size={14} />}
                <span>{gap(day.remaining.protein_g, 'g', ' de proteína')}</span>
              </p>
            )}
          </div>
        </section>

        <section class="card compact-card" aria-label="Otros macros e hidratación">
          <MacroBar small label="Carbohidratos" unit="g" consumed={day.consumed.carbs_g} target={t?.carbs_g ?? null} />
          <MacroBar small label="Grasa" unit="g" consumed={day.consumed.fat_g} target={t?.fat_g ?? null} />
          <MacroBar small tone="water" label="Agua" unit="ml" consumed={day.water_ml} target={t?.water_ml ?? null} />
          {lastWater && (
            <div class="water-undo-row">
              <button type="button" class="link" aria-label="Quitar último vaso de agua" onClick={() => void undoWater(lastWater.id)}>
                Quitar último vaso (−{lastWater.ml} ml)
              </button>
            </div>
          )}
        </section>

        {plan && (
          plan.activity === 'descanso'
            ? <p class="card plan-line">{planText}</p>
            : <a class="card plan-line" href={`/entreno/sugerido${suffix}`}>{planText}{planDone ? ' · ✓ hecho' : ''}</a>
        )}

        {!day.workouts?.length && (
          <a class="banner banner-cta sugg-cta" href={`/entreno/sugerido${suffix}`}>
            <span class="banner-lead">
              <span class="banner-icon"><IconSparkles size={17} /></span>
              <span>
                {day.workout_suggestion
                  ? <><strong>Sugerencia de hoy:</strong> {day.workout_suggestion.title} · <span class="muted">{day.workout_suggestion.summary}</span></>
                  : '¿Qué entreno hoy? Sugerencia según tu sueño y carga'}
              </span>
            </span>
            <IconChevronRight size={18} />
          </a>
        )}

        {!!day.meals?.length && (
          <section aria-label="Comidas">
            <div class="section-head">
              <h2>Comidas</h2>
              <span class="count-pill">{day.meals.length}</span>
            </div>
            <ul class="meals">
              {day.meals.map((m) => {
                const slotLabel = SLOT_LABEL[m.slot as Slot] ?? m.slot;
                return (
                  <li key={m.id} class="meal-row">
                    {m.photo_key && (
                      <img class="meal-thumb" src={`/api/meals/photo/${m.photo_key}`} alt={slotLabel} loading="lazy" />
                    )}
                    <div class="meal-body">
                      <div class="meal-head">
                        <strong>{slotLabel}</strong>
                        <span class="muted">·</span>
                        <span class="num">{m.kcal} kcal</span>
                        <span class="muted">·</span>
                        <span class="num">{m.protein_g} g prot</span>
                      </div>
                      {m.items.length > 0 && <div class="muted meal-items-line">{m.items.join(', ')}</div>}
                      <div class="meal-actions">
                        <a class="link" href={`/comida/editar/${m.id}${suffix}`}>Editar</a>
                        <button type="button" class="link alert" aria-label={`Eliminar comida ${slotLabel}`} onClick={() => void deleteMeal(m.id)}>Quitar</button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <a class="banner banner-cta sugg-cta compact" href={`/entreno/sugerido${suffix}`}>
              <span class="banner-lead">
                <span class="banner-icon"><IconSparkles size={17} /></span>
                <span>
                  {day.workout_suggestion
                    ? <>Sugerencia: {day.workout_suggestion.title} · <span class="muted">{day.workout_suggestion.summary}</span></>
                    : '¿Otra sesión? Ver sugerencia de entreno'}
                </span>
              </span>
              <IconChevronRight size={18} />
            </a>
          </section>
        )}

        {!!day.workouts?.length && (
          <section aria-label="Entrenos">
            <div class="section-head">
              <h2>Entrenos</h2>
              <span class="count-pill">{day.workouts.length}</span>
            </div>
            <ul class="workouts">
              {day.workouts.map((w) => {
                const label = (w.activity && ACTIVITY_LABEL[w.activity]) || KIND[w.kind] || 'Entreno';
                const metrics = deviceMetricItems(w);
                const zones = parseZones(w.hr_zones);
                const zoneTotal = zones ? zones.reduce((s, z) => s + z, 0) : 0;
                const dist = w.distance_m
                  ? (w.kind === 'swim' || w.distance_m < 1000 ? `${Math.round(w.distance_m)} m` : `${(w.distance_m / 1000).toFixed(2)} km`)
                  : null;
                return (
                  <li key={w.id} class="workout-row">
                    <div class="workout-main">
                      <span>{label}{w.stroke ? ` (${w.stroke})` : ''}:
                        {dist ? <> <span class="num">{dist}</span> ·</> : null}
                        {' '}<span class="num">{Math.round(w.duration_min)} min</span>
                        {w.rpe ? <> · RPE <span class="num">{w.rpe}</span></> : null}
                        {w.kcal_net ? <> · <span class="num">{Math.round(w.kcal_net)} kcal</span></> : null}</span>
                      <button type="button" class="link alert" aria-label={`Eliminar entreno ${label}`} onClick={() => void deleteWorkout(w.id)}>Quitar</button>
                    </div>
                    {(metrics.length > 0 || zones) && (
                      <details class="more workout-device">
                        <summary>Datos del reloj</summary>
                        <dl class="metric-grid">
                          {metrics.map(([k, v]) => <div key={k}><dt>{k}</dt><dd class="num">{v}</dd></div>)}
                        </dl>
                        {zones && zoneTotal > 0 && (
                          <div class="hr-zones" aria-label="Zonas de frecuencia cardiaca">
                            <div class="hr-zones-bar" aria-hidden="true">
                              {zones.map((z, i) => z > 0 ? <span key={i} class={`z${i + 1}`} style={{ flexGrow: z }} /> : null).reverse()}
                            </div>
                            <ul>
                              {zones.map((z, i) => ({ z, i })).reverse().map(({ z, i }) => (
                                <li key={i}><span class={`zone-dot z${i + 1}`} aria-hidden="true" />{ZONE_LABELS[i]} <span class="num">{z < 1 && z > 0 ? '<1' : Math.round(z)} min</span></li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
            <a class="banner banner-cta sugg-cta compact" href={`/entreno/sugerido${suffix}`}>
              <span class="banner-lead">
                <span class="banner-icon"><IconSparkles size={17} /></span>
                <span>
                  {day.workout_suggestion
                    ? <>Sugerencia: {day.workout_suggestion.title} · <span class="muted">{day.workout_suggestion.summary}</span></>
                    : '¿Otra sesión? Ver sugerencia de entreno'}
                </span>
              </span>
              <IconChevronRight size={18} />
            </a>
          </section>
        )}

        <div class="avg-card">
          <span class="muted">Promedio de 7 días</span>
          <span><span class="num">{day.avg7.kcal}</span> kcal · <span class="num">{day.avg7.protein_g} g</span> proteína</span>
        </div>
      </div>

      <nav class="dock" aria-label="Registrar">
        <a class="primary" href={`/comida/nueva${suffix}`}>
          <IconUtensils size={17} />
          <span>+ Comida</span>
        </a>
        <a href={`/entreno/nuevo${suffix}`}>
          <IconWave size={17} />
          <span>+ Entreno</span>
        </a>
        <button type="button" class={waterPulse ? 'water-btn pop' : 'water-btn'} onClick={addWater} aria-label="+250 ml de agua">
          <IconDrop size={17} />
          <span>+250 ml</span>
          {waterPulse && <span class="water-toast" aria-hidden="true">+250 ml</span>}
        </button>
      </nav>
    </main>
  );
}
