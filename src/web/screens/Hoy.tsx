import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb, save, remove, getRejected, clearRejected, type RejectedEntry } from '../db/local';
import { syncNow } from '../db/sync';
import { MacroBar } from '../components/MacroBar';
import { newId } from '../../shared/ids';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { sumNutrients, type Nutrients } from '../../shared/nutrition';
import { queryDate, todayLocal } from '../today';
import { formatHours } from '../../shared/sleep';
import { SLOT_LABEL, type Slot } from '../slots';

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
  workouts?: { id: string; kind: string; duration_min: number; rpe: number | null; kcal_net: number | null; distance_m?: number | null }[];
};

const KIND: Record<string, string> = { swim: 'Natación', gym: 'Ejercicios', other: 'Entreno' };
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
      duration_min: Number(w.duration_min),
      rpe: w.rpe == null ? null : Number(w.rpe),
      kcal_net: w.kcal_net == null ? null : Number(w.kcal_net),
      distance_m: w.distance_m == null ? null : Number(w.distance_m),
    }));

  const localWellness = await localDb.table('wellness').get(date);
  const cached = (await localDb.meta.get(`day:${date}`))?.value as Day | undefined;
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
  };
}

function gap(rem: number, unit: string, what: string) {
  const r = Math.round(rem);
  return r > 0 ? `Faltan ${r} ${unit}${what}` : `Meta de ${what.replace(/^ de /, '') || unit} cumplida (+${-r} ${unit})`;
}

export function Hoy() {
  const today = todayLocal();
  const [date, setDate] = useState(() => queryDate() ?? today);
  const [day, setDay] = useState<Day | null>(null);
  const [offline, setOffline] = useState(false);
  const [rejected, setRejected] = useState<RejectedEntry[]>([]);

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

  async function addWater() {
    const id = newId();
    const logged_at = new Date().toISOString();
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

  if (!day) return <p class="muted">Cargando el día…</p>;
  const t = day.targets;
  const lastWater = day.water_logs && day.water_logs.length > 0 ? day.water_logs[day.water_logs.length - 1] : null;

  return (
    <main>
      <header class="top">
        <div class="date-nav">
          <button type="button" class="link" aria-label="Día anterior" onClick={() => setDate((d) => addDays(d, -1))}>←</button>
          <h1>{heading}</h1>
          <button type="button" class="link" aria-label="Día siguiente" disabled={date >= today} onClick={() => setDate((d) => addDays(d, 1))}>→</button>
        </div>
        <a href="/perfil">Perfil</a>
      </header>
      {offline && <p class="banner offline">Sin conexión. Mostrando lo guardado en el teléfono; se sincroniza al volver la señal.</p>}
      {rejected.length > 0 && (
        <div class="banner offline" role="alert">
          <p>{rejected.length === 1 ? '1 registro no se pudo guardar' : `${rejected.length} registros no se pudieron guardar`} en el servidor
            ({[...new Set(rejected.map((r) => r.reason))].join(', ')}). Revisa los datos y vuelve a capturarlos.</p>
          <button type="button" class="btn" onClick={async () => { await clearRejected(); setRejected([]); }}>Entendido</button>
        </div>
      )}
      {!day.wellness && <a class="banner" href={`/checkin${suffix}`}>Check-in matutino: sueño, fatiga y dolor en 20 segundos</a>}
      {day.wellness?.sleep_h != null && (
        <p class="sleep-line">Anoche dormiste <span class="num">{formatHours(day.wellness.sleep_h)}</span>
          {day.wellness.sleep_quality ? <span class="muted"> · calidad {day.wellness.sleep_quality} de 7 (1 = muy bien)</span> : null}</p>
      )}
      {!t && <a class="banner" href="/perfil">Completa tu perfil para calcular tus metas</a>}

      <MacroBar label="Calorías" unit="kcal" consumed={day.consumed.kcal} target={t?.kcal ?? null} />
      {day.remaining && <p>{gap(day.remaining.kcal, 'kcal', '')}</p>}
      <MacroBar label="Proteína" unit="g" consumed={day.consumed.protein_g} target={t?.protein_g ?? null} />
      {day.remaining && <p>{gap(day.remaining.protein_g, 'g', ' de proteína')}</p>}
      <MacroBar small label="Carbohidratos" unit="g" consumed={day.consumed.carbs_g} target={t?.carbs_g ?? null} />
      <MacroBar small label="Grasa" unit="g" consumed={day.consumed.fat_g} target={t?.fat_g ?? null} />
      <MacroBar small label="Agua" unit="ml" consumed={day.water_ml} target={t?.water_ml ?? null} />
      {lastWater && (
        <p><button type="button" class="link" aria-label="Quitar último vaso de agua" onClick={() => void undoWater(lastWater.id)}>
          Quitar último vaso (−{lastWater.ml} ml)
        </button></p>
      )}

      {!!day.meals?.length && (
        <>
          <h2>Comidas</h2>
          <ul class="meals">
            {day.meals.map((m) => {
              const slotLabel = SLOT_LABEL[m.slot as Slot] ?? m.slot;
              return (
                <li key={m.id} class="meal-row">
                  {m.photo_key && (
                    <img class="meal-thumb" src={`/api/meals/photo/${m.photo_key}`} alt={slotLabel} loading="lazy" />
                  )}
                  <div class="meal-body">
                    <strong>{slotLabel}</strong> · <span class="num">{m.kcal} kcal</span> · <span class="num">{m.protein_g} g</span> prot
                    {m.items.length > 0 && <div class="muted">{m.items.join(', ')}</div>}
                    <div class="meal-actions">
                      <a class="link" href={`/comida/editar/${m.id}${suffix}`}>Editar</a>
                      <button type="button" class="link alert" aria-label={`Eliminar comida ${slotLabel}`} onClick={() => void deleteMeal(m.id)}>Quitar</button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {!!day.workouts?.length && (
        <>
          <h2>Entrenos</h2>
          <ul class="workouts">
            {day.workouts.map((w) => {
              const label = KIND[w.kind] ?? 'Entreno';
              return (
                <li key={w.id} class="workout-row">
                  <span>{label}: <span class="num">{w.duration_min} min</span>
                    {w.rpe ? <> · RPE <span class="num">{w.rpe}</span></> : null}
                    {w.kcal_net ? <> · <span class="num">{Math.round(w.kcal_net)} kcal</span></> : null}</span>
                  <button type="button" class="link alert" aria-label={`Eliminar entreno ${label}`} onClick={() => void deleteWorkout(w.id)}>Quitar</button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p class="muted">Promedio de 7 días: <span class="num">{day.avg7.kcal}</span> kcal y <span class="num">{day.avg7.protein_g} g</span> de proteína</p>

      <nav class="dock" aria-label="Registrar">
        <a class="primary" href={`/comida/nueva${suffix}`}>+ Comida</a>
        <a href={`/entreno/nuevo${suffix}`}>+ Entreno</a>
        <button type="button" onClick={addWater} aria-label="+250 ml de agua">+250 ml</button>
      </nav>
    </main>
  );
}
