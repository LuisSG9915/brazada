import { dayEntryOf } from '../../shared/plan';
import { finishedDays } from '../../shared/progress';
import { loadDayTraining } from '../training/day-plan';
import { scoped } from '../db/scoped';
import { SODIUM_UNKNOWN } from '../foods/queries';
import { hasPregnancyOrLactation, parseConditions } from '../../shared/clinical';
import { addDays, ageOn, localDate, weekOf } from '../../shared/dates';
import { NUTRIENT_KEYS, sumNutrients, type Nutrients } from '../../shared/nutrition';
import {
  CARB_RELOAD_G_PER_KG,
  carbReloadKcal,
  computeWeeklyBuffer,
  dailyTargets,
  plannedExerciseEstimate,
  plannedKcal,
  type Goal,
  type Sex,
  type WeeklyBuffer,
  type WorkoutKind,
} from '../../shared/targets';
import { bmiOf, goalBlockedReason, kcalSafetyFloor } from '../../shared/safety';
import { TDEE_MAX_AGE_DAYS, tdeeStillValid } from '../../shared/tdee';
import { type DayActivity, type DayPlanEntry, type TrainingProfile } from '../../shared/training-profile';
import { summarizeWorkoutSuggestion } from '../suggestions/suggest';
import { computeEnergyBalance3d, type EnergyBalanceDay } from '../../shared/readiness';
import { defaultRpe } from '../../shared/load';
import { mealError, type GramSource, type RangeItem } from '../../shared/kcal-range';
import { DEVICE_COLS, type DeviceMetrics } from '../../shared/workout-metrics';

export type DaySummary = {
  date: string;
  consumed: Nutrients;
  /** El día tiene algún alimento sin sodio conocido: `consumed.sodium_mg` es un mínimo. */
  sodium_incomplete: boolean;
  water_ml: number;
  steps: number | null;
  /** Kcal activas de todo el día según el reloj. */
  active_kcal: number | null;
  /** Parte de `active_kcal` que subió la meta (lo que no estaba ya incluido). */
  active_extra_kcal: number;
  active_min: number;
  sessions_week: number;
  water_logs: { id: string; ml: number; logged_at: string }[];
  targets: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number } | null;
  reason?: 'perfil_incompleto';
  remaining: { kcal: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  avg7: { kcal: number; protein_g: number };
  meals: {
    id: string;
    slot: string;
    eaten_at: string;
    photo_key: string | null;
    kcal: number;
    protein_g: number;
    items: string[];
    /** Error de kcal hacia cada lado, sin redondear; solo para mostrar el rango. */
    kcal_err?: number;
  }[];
  workouts: ({
    id: string;
    kind: WorkoutKind;
    stroke: string | null;
    distance_m: number | null;
    duration_min: number;
    rpe: number | null;
    load_srpe: number | null;
    kcal_net: number | null;
    activity: string | null;
    title?: string | null;
  } & DeviceMetrics)[];
  wellness: {
    hooper: number | null;
    sleep_h: number | null;
    sleep_quality: number | null;
    mood: number | null;
    mood_note: string | null;
    stress: number | null;
    fatigue: number | null;
    resting_hr: number | null;
    hrv_ms: number | null;
    spo2_pct: number | null;
  } | null;
  weight_kg: number | null;
  workout_suggestion: {
    id: string;
    kind: 'swim' | 'gym' | 'rest' | 'walk' | 'coach' | 'sport';
    title: string;
    summary: string;
    accepted: number | null;
  } | null;
  planned_projection: { active: boolean; label: string; exercise_kcal: number } | null;
  fueling_tip: string | null;
  weekly_buffer?: WeeklyBuffer | null;
  /** Por qué la app no muestra una meta de kcal: en embarazo o lactancia no conocemos el gasto extra. */
  kcal_note?: 'embarazo';
};

const PLANNED_LABEL: Record<Exclude<DayActivity, 'descanso'>, string> = {
  natacion: 'Incluye tu natación planeada de hoy',
  gimnasio: 'Incluye tu gimnasio planeado de hoy',
  casa: 'Incluye tu entreno en casa planeado de hoy',
  caminata: 'Incluye tu caminata planeada de hoy',
  carrera: 'Incluye tu carrera planeada de hoy',
  bici: 'Incluye tu bici planeada de hoy',
  futbol: 'Incluye tu fútbol planeado de hoy',
};

type TrainingProfileRow = {
  activities: string;
  equipment: string;
  week: string;
  onboarding_state: TrainingProfile['onboarding_state'];
  updated_at: string;
};

function parseTrainingProfile(row: TrainingProfileRow | undefined): TrainingProfile | null {
  if (!row) return null;
  try {
    return {
      activities: JSON.parse(row.activities),
      equipment: JSON.parse(row.equipment),
      week: JSON.parse(row.week),
      onboarding_state: row.onboarding_state,
      updated_at: row.updated_at,
    };
  } catch {
    return null;
  }
}

function buildFuelingTip(opts: {
  todayPlan: DayPlanEntry | null;
  hasWorkouts: boolean;
  remainingProteinG: number | null;
  waterMl: number;
  waterTargetMl: number | null;
}): string | null {
  const { todayPlan, hasWorkouts, remainingProteinG, waterMl, waterTargetMl } = opts;
  if (hasWorkouts) {
    if (remainingProteinG != null && remainingProteinG >= 20) {
      return 'Post-entreno: prioriza proteína y agua para recuperar bien.';
    }
    if (waterTargetMl != null && waterTargetMl > 0 && waterMl < waterTargetMl * 0.6) {
      return 'Post-entreno: repón líquidos con agua o electrolitos.';
    }
    return null;
  }
  if (!todayPlan || todayPlan.activity === 'descanso') return null;
  if (todayPlan.activity === 'natacion') {
    return 'Pre-alberca: 30–60 min antes, elige carbohidratos fáciles (plátano, pan con miel o avena ligera) y agua.';
  }
  if (todayPlan.activity === 'gimnasio' || todayPlan.activity === 'casa') {
    return 'Pre-entreno: llega con energía con una porción ligera de carbohidratos y agua 45 min antes.';
  }
  if (todayPlan.activity !== 'caminata') {
    return 'Antes de entrenar: lleva agua y un snack ligero de carbohidratos si la sesión es larga.';
  }
  return 'Antes de caminar: lleva agua y, si es larga, un snack ligero.';
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const NUTRIENT_SUMS = NUTRIENT_KEYS.map((k) => `COALESCE(SUM(mi.${k}),0) AS ${k}`).join(', ');

type WellnessRow = {
  hooper: number | null;
  sleep_h: number | null;
  sleep_quality: number | null;
  mood: number | null;
  mood_note: string | null;
  stress: number | null;
  fatigue: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
  spo2_pct: number | null;
};

type ProfileRow = {
  sex: Sex | null;
  birth_date: string | null;
  height_cm: number | null;
  goal: Goal | null;
  protein_g_per_kg: number;
  ed_screen_positive: number | null;
  conditions: string | null;
};
type MealRow = {
  id: string;
  slot: string;
  eaten_at: string;
  photo_key: string | null;
  input_mode: string;
  item_id: string | null;
  kcal: number | null;
  protein_g: number | null;
  item_name: string | null;
  sodium_unknown: number;
  grams: number | null;
  ai_grams: number | null;
  ai_confidence: number | null;
  cal_factor: number | null;
  grams_source: GramSource | null;
};

export async function daySummary(db: D1Database, userId: string, date: string): Promise<DaySummary> {
  const q = scoped(db, userId);

  const [
    perDayRes,
    waterLogsRes,
    mealRowsRes,
    workoutsRes,
    wellnessRes,
    weightRes,
    profileRes,
    suggRes,
    adaptiveRes,
    existingTargetRes,
    trainingProfileRes,
    stepsRes,
    sessionsWeekRes,
    completeRes,
    energyRes,
    trainedRes,
    tzRes,
  ] = await db.batch([
    q.stmt(
      `SELECT m.local_date, ${NUTRIENT_SUMS}
         FROM meal_items mi JOIN meals m ON m.id = mi.meal_id
        WHERE mi.user_id = :uid AND m.user_id = :uid AND mi.deleted_at IS NULL AND m.deleted_at IS NULL
          AND m.local_date BETWEEN ? AND ?
        GROUP BY m.local_date`,
      addDays(date, -6),
      date,
    ),
    q.stmt(
      'SELECT id, ml, logged_at FROM water_logs WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL ORDER BY logged_at, id',
      date,
    ),
    q.stmt(
      `SELECT m.id, m.slot, m.eaten_at, m.photo_key, m.input_mode, mi.id AS item_id,
              mi.kcal, mi.protein_g, mi.grams, mi.ai_grams, mi.ai_confidence, mi.cal_factor, mi.grams_source, COALESCE(f.name_es, r.name) AS item_name,
              ${SODIUM_UNKNOWN} AS sodium_unknown
         FROM meals m
         LEFT JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
         LEFT JOIN foods f ON f.id = mi.food_id
         LEFT JOIN recipes r ON r.id = mi.recipe_id
        WHERE m.user_id = :uid AND m.local_date = ? AND m.deleted_at IS NULL
        ORDER BY m.eaten_at, m.id, mi.id`,
      date,
    ),
    q.stmt(
      `SELECT id, kind, title, stroke, distance_m, duration_min, rpe, load_srpe, kcal_net, ${DEVICE_COLS.join(', ')} FROM workouts
        WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL ORDER BY started_at, id`,
      date,
    ),
    q.stmt(
      `SELECT hooper, sleep_h, sleep_quality, mood, mood_note, stress, fatigue, resting_hr, hrv_ms, spo2_pct
         FROM wellness WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL`,
      date,
    ),
    q.stmt(
      `SELECT weight_kg FROM body_metrics WHERE user_id = :uid AND local_date <= ? AND deleted_at IS NULL AND weight_kg IS NOT NULL
        ORDER BY local_date DESC, updated_at DESC LIMIT 1`,
      date,
    ),
    q.stmt(
      'SELECT sex, birth_date, height_cm, goal, protein_g_per_kg, ed_screen_positive, conditions FROM profiles WHERE user_id = :uid',
    ),
    q.stmt(
      `SELECT id, output, accepted FROM suggestions
        WHERE user_id = :uid AND for_date = ? AND kind = 'suggest_workout'
        ORDER BY created_at DESC LIMIT 1`,
      date,
    ),
    q.stmt(
      `SELECT tdee_kcal, exercise_avg_kcal, trend_weight_kg FROM tdee_estimates
        WHERE user_id = :uid AND method = 'adaptive' AND exercise_avg_kcal IS NOT NULL AND week_start <= ? AND week_start >= ?
        ORDER BY week_start DESC LIMIT 1`,
      date,
      addDays(date, -TDEE_MAX_AGE_DAYS),
    ),
    q.stmt(
      `SELECT local_date, kcal, protein_g, carbs_g, fat_g, water_ml, basis FROM daily_targets
        WHERE user_id = :uid AND local_date BETWEEN ? AND ?`,
      addDays(date, -6),
      date,
    ),
    q.stmt(
      'SELECT activities, equipment, week, onboarding_state, updated_at FROM training_profiles WHERE user_id = :uid',
    ),
    q.stmt('SELECT steps FROM daily_steps WHERE user_id = :uid AND local_date = ?', date),
    q.stmt(
      'SELECT COUNT(*) AS n FROM workouts WHERE user_id = :uid AND local_date BETWEEN ? AND ? AND deleted_at IS NULL',
      weekOf(date)[0],
      date,
    ),
    q.stmt(
      'SELECT local_date FROM day_status WHERE user_id = :uid AND local_date BETWEEN ? AND ? AND deleted_at IS NULL',
      addDays(date, -6),
      date,
    ),
    q.stmt('SELECT active_kcal FROM daily_energy WHERE user_id = :uid AND local_date = ?', date),
    q.stmt(
      'SELECT DISTINCT local_date FROM workouts WHERE user_id = :uid AND local_date BETWEEN ? AND ? AND deleted_at IS NULL',
      addDays(date, -6),
      date,
    ),
    q.stmt('SELECT tz FROM users WHERE id = :uid'),
  ]);
  const trainedDays = new Set((trainedRes.results as { local_date: string }[]).map((r) => r.local_date));
  const userToday = localDate(
    new Date().toISOString(),
    (tzRes.results[0] as { tz: string } | undefined)?.tz ?? 'America/Mexico_City',
  );
  /** Solo los días marcados como completos comparan consumo contra meta. */
  const completeDays = new Set((completeRes.results as { local_date: string }[]).map((r) => r.local_date));

  const perDay = perDayRes.results as (Nutrients & { local_date: string })[];
  const today = perDay.find((d) => d.local_date === date);
  const consumed = sumNutrients(today ? [today] : []);
  const averaged = finishedDays(perDay, (d) => d.local_date === userToday);
  const avg7 = averaged.length
    ? {
        kcal: Math.round(averaged.reduce((s, d) => s + d.kcal, 0) / averaged.length),
        protein_g: round1(averaged.reduce((s, d) => s + d.protein_g, 0) / averaged.length),
      }
    : { kcal: 0, protein_g: 0 };

  const waterLogs = waterLogsRes.results as { id: string; ml: number; logged_at: string }[];
  const waterMl = waterLogs.reduce((s, r) => s + r.ml, 0);
  const mealRows = mealRowsRes.results as MealRow[];
  const mealMap = new Map<
    string,
    {
      id: string;
      slot: string;
      eaten_at: string;
      photo_key: string | null;
      kcal: number;
      protein_g: number;
      items: string[];
      input_mode: string;
      rangeItems: RangeItem[];
    }
  >();
  for (const r of mealRows) {
    const m = mealMap.get(r.id) ?? {
      id: r.id,
      slot: r.slot,
      eaten_at: r.eaten_at,
      photo_key: r.photo_key,
      kcal: 0,
      protein_g: 0,
      items: [],
      input_mode: r.input_mode,
      rangeItems: [],
    };
    // La comida sin alimentos llega como una fila con todo null.
    if (r.item_id != null) {
      m.rangeItems.push({
        kcal: r.kcal ?? 0,
        grams: r.grams ?? 0,
        ai_grams: r.ai_grams,
        ai_confidence: r.ai_confidence,
        cal_factor: r.cal_factor,
        grams_source: r.grams_source,
      });
    }
    if (r.kcal != null) m.kcal += r.kcal;
    if (r.protein_g != null) m.protein_g += r.protein_g;
    if (r.item_name) m.items.push(r.item_name);
    mealMap.set(r.id, m);
  }
  const meals = [...mealMap.values()].map(({ input_mode, rangeItems, ...m }) => ({
    ...m,
    kcal: Math.round(m.kcal),
    protein_g: round1(m.protein_g),
    kcal_err: mealError(rangeItems, input_mode),
  }));
  const workouts = workoutsRes.results as ({
    id: string;
    kind: WorkoutKind;
    stroke: string | null;
    distance_m: number | null;
    duration_min: number;
    moving_min: number | null;
    rpe: number | null;
    load_srpe: number | null;
    kcal_net: number | null;
    activity: string | null;
  } & DeviceMetrics)[];
  const wellness = (wellnessRes.results[0] as WellnessRow | undefined) ?? null;
  const w = (weightRes.results[0] as { weight_kg: number } | undefined) ?? null;
  const profile = (profileRes.results[0] as ProfileRow | undefined) ?? null;
  const suggRow = (suggRes.results[0] as { id: string; output: string; accepted: number | null } | undefined) ?? null;
  const trainingProfile = parseTrainingProfile(trainingProfileRes.results[0] as TrainingProfileRow | undefined);
  const todayPlan = dayEntryOf(await loadDayTraining(db, userId, date, trainingProfile));

  const out: DaySummary = {
    date,
    consumed,
    sodium_incomplete: mealRows.some((r) => r.sodium_unknown === 1),
    water_ml: waterMl,
    steps: (stepsRes.results[0] as { steps: number } | undefined)?.steps ?? null,
    active_kcal: (energyRes.results[0] as { active_kcal: number } | undefined)?.active_kcal ?? null,
    active_extra_kcal: 0,
    active_min: Math.round(workouts.reduce((s, w) => s + (w.duration_min ?? 0), 0)),
    sessions_week: (sessionsWeekRes.results[0] as { n: number } | undefined)?.n ?? 0,
    water_logs: waterLogs,
    targets: null,
    remaining: null,
    avg7,
    meals,
    workouts: workouts.map((x) => ({ ...x })),
    wellness: wellness
      ? {
          hooper: wellness.hooper,
          sleep_h: wellness.sleep_h,
          sleep_quality: wellness.sleep_quality,
          mood: wellness.mood,
          mood_note: wellness.mood_note,
          stress: wellness.stress,
          fatigue: wellness.fatigue,
          resting_hr: wellness.resting_hr,
          hrv_ms: wellness.hrv_ms,
          spo2_pct: wellness.spo2_pct,
        }
      : null,
    weight_kg: w?.weight_kg ?? null,
    workout_suggestion: suggRow ? summarizeWorkoutSuggestion(suggRow) : null,
    planned_projection: null,
    fueling_tip: buildFuelingTip({
      todayPlan,
      hasWorkouts: workouts.length > 0,
      remainingProteinG: null,
      waterMl,
      waterTargetMl: null,
    }),
  };

  if (!profile?.sex || !profile.height_cm || !profile.birth_date || w == null) {
    out.reason = 'perfil_incompleto';
    return out;
  }

  const pregnant = hasPregnancyOrLactation(parseConditions(profile.conditions));
  if (pregnant) out.kcal_note = 'embarazo';
  const estimate =
    (adaptiveRes.results[0] as
      { tdee_kcal: number; exercise_avg_kcal: number | null; trend_weight_kg: number | null } | undefined) ?? null;
  const adaptive = estimate && !pregnant && tdeeStillValid(estimate.trend_weight_kg, w.weight_kg) ? estimate : null;
  const age = ageOn(profile.birth_date, date);
  // En un día que ya pasó, lo planeado y no hecho no se gastó.
  const planned =
    date >= userToday && workouts.length === 0 && todayPlan && todayPlan.activity !== 'descanso'
      ? { activity: todayPlan.activity, est: plannedExerciseEstimate(todayPlan, w.weight_kg) }
      : null;
  const baseTargets = dailyTargets({
    activeKcal: out.active_kcal,
    plannedKcal: planned?.est.kcal ?? 0,
    adaptive: adaptive ? { tdeeKcal: adaptive.tdee_kcal, exerciseAvgKcal: adaptive.exercise_avg_kcal ?? 0 } : null,
    profile: {
      sex: profile.sex,
      heightCm: profile.height_cm,
      goal: profile.goal ?? 'mantener',
      protein_g_per_kg: profile.protein_g_per_kg,
      ed_screen_positive: profile.ed_screen_positive,
      conditions: profile.conditions,
    },
    weightKg: w.weight_kg,
    age,
    workouts: workouts.map((x) => ({
      kind: x.kind,
      rpe: x.rpe ?? defaultRpe(x.activity),
      durationMin: x.duration_min,
      movingMin: x.moving_min,
      stroke: x.stroke,
      activity: x.activity,
      srpe: x.load_srpe ?? 0,
      kcalDevice: x.kcal_device,
    })),
  });
  out.active_extra_kcal = Number(baseTargets.basis.active_extra_kcal ?? 0);

  let t = baseTargets;
  if (planned) {
    // Con el mismo ajuste por objetivo que recibirá el entreno al registrarse: así la meta no baja por anotarlo.
    const est = {
      ...planned.est,
      kcal: Math.round(planned.est.kcal * (1 + Number(baseTargets.basis.goal_adjust ?? 0))),
    };
    if (est.kcal > 0 || est.carbs_bonus > 0 || est.water_ml > 0) {
      const kcal = baseTargets.kcal + est.kcal;
      const carbs_g = baseTargets.carbs_g + est.carbs_bonus;
      const fat_g = Math.max(0, Math.round((kcal - baseTargets.protein_g * 4 - carbs_g * 4) / 9));
      const water_ml = baseTargets.water_ml + est.water_ml;
      t = {
        ...baseTargets,
        kcal,
        carbs_g,
        fat_g,
        water_ml,
        basis: {
          ...baseTargets.basis,
          planned_projection: true,
          planned_activity: planned.activity,
          planned_exercise_kcal: est.kcal,
        },
      };
      out.planned_projection = {
        active: true,
        label: PLANNED_LABEL[planned.activity],
        exercise_kcal: est.kcal,
      };
    }
  }

  /** Meta guardada de un día anterior, sin la recarga ni el plan que no se cumplió. */
  const settledKcal = (r: { local_date: string; kcal: number | null; basis: string | null }): number =>
    r.kcal! - carbReloadKcal(r.basis) - (trainedDays.has(r.local_date) ? 0 : plannedKcal(r.basis));
  const targetRows = existingTargetRes.results as {
    local_date: string;
    kcal: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fat_g: number | null;
    water_ml: number | null;
    basis: string | null;
  }[];

  // Recarga de carbos: déficit energético severo en los 3 días previos (misma regla que readiness `recarga_carbs`).
  const energyDays: EnergyBalanceDay[] = [];
  for (const d of perDay) {
    if (d.local_date >= date || !completeDays.has(d.local_date)) continue;
    const row = targetRows.find((r) => r.local_date === d.local_date);
    if (!row || row.kcal == null || row.kcal <= 0) continue;
    energyDays.push({
      local_date: d.local_date,
      intake_kcal: d.kcal,
      target_kcal: settledKcal(row),
      intake_protein_g: d.protein_g,
      target_protein_g: row.protein_g,
    });
  }
  const energy3d = computeEnergyBalance3d(energyDays, date);
  if (energy3d?.severe_deficit) {
    const extraG = Math.round(w.weight_kg * CARB_RELOAD_G_PER_KG);
    t = {
      ...t,
      carbs_g: t.carbs_g + extraG,
      kcal: t.kcal + extraG * 4,
      basis: {
        ...t.basis,
        carb_reload: true,
        carb_reload_g: extraG,
        carb_reload_kcal: extraG * 4,
        energy_ratio_3d: energy3d.avg_kcal_ratio,
      },
    };
  }

  const basisJson = JSON.stringify(t.basis);
  const existingTarget = targetRows.find((r) => r.local_date === date) ?? null;
  const targetUnchanged =
    existingTarget != null &&
    existingTarget.kcal === t.kcal &&
    existingTarget.protein_g === t.protein_g &&
    existingTarget.carbs_g === t.carbs_g &&
    existingTarget.fat_g === t.fat_g &&
    existingTarget.water_ml === t.water_ml &&
    existingTarget.basis === basisJson;
  if (!targetUnchanged) {
    await q.run(
      `INSERT INTO daily_targets (user_id, local_date, kcal, protein_g, carbs_g, fat_g, water_ml, basis)
       VALUES (:uid, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, local_date) DO UPDATE SET kcal=excluded.kcal, protein_g=excluded.protein_g,
         carbs_g=excluded.carbs_g, fat_g=excluded.fat_g, water_ml=excluded.water_ml, basis=excluded.basis`,
      date,
      t.kcal,
      t.protein_g,
      t.carbs_g,
      t.fat_g,
      t.water_ml,
      basisJson,
    );
  }
  out.targets = { kcal: t.kcal, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g, water_ml: t.water_ml };
  out.remaining = {
    kcal: round1(t.kcal - consumed.kcal),
    protein_g: round1(t.protein_g - consumed.protein_g),
    carbs_g: round1(t.carbs_g - consumed.carbs_g),
    fat_g: round1(t.fat_g - consumed.fat_g),
  };
  out.fueling_tip = buildFuelingTip({
    todayPlan,
    hasWorkouts: workouts.length > 0,
    remainingProteinG: out.remaining.protein_g,
    waterMl,
    waterTargetMl: t.water_ml,
  });
  const targetByDate = new Map(targetRows.filter((r) => r.kcal != null).map((r) => [r.local_date, settledKcal(r)]));
  const pastDays = perDay
    .filter((d) => d.local_date < date && d.kcal > 0 && completeDays.has(d.local_date))
    .sort((a, b) => a.local_date.localeCompare(b.local_date))
    .map((d) => ({
      date: d.local_date,
      consumedKcal: d.kcal,
      targetKcal: targetByDate.get(d.local_date) ?? baseTargets.kcal,
    }));
  // Donde no se permite déficit (embarazo, cribado, menor, bajo peso) tampoco se recortan kcal por la semana.
  const deficitBlocked = goalBlockedReason('perder', {
    age,
    edScreenPositive: profile.ed_screen_positive === 1,
    pregnantOrLactating: pregnant,
    bmi: bmiOf(w.weight_kg, profile.height_cm),
  });
  if (deficitBlocked) return out;
  out.weekly_buffer = computeWeeklyBuffer({
    days: pastDays,
    todayTarget: { kcal: t.kcal, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g },
    weightKg: w.weight_kg,
    kcalFloor: kcalSafetyFloor(profile.sex, age),
  });
  return out;
}
