import { uxFirstMeal } from '../ux';
import { WeeklyBufferNote } from '../components/WeeklyBufferNote';
import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { slotForTime, SLOT_LABEL } from '../slots';
import { getUserTz, queryDate, todayLocal } from '../today';
import { isoForLocalDate } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { NUTRIENT_KEYS, clampGrams, sumNutrients, type Nutrients } from '../../shared/nutrition';
import type { WeeklyBuffer } from '../../shared/targets';
import { AllergenNote, useAllergies } from '../components/AllergenNote';
import { DayCompleteToggle } from '../components/DayCompleteToggle';
import { Mascot } from '../components/Mascot';
import { getMascotName } from '../mascot-name';
import { IconBack } from '../components/Icons';
import { navigateBack } from '../back';
import { isGentleMode } from '../gentle-mode';

type Item = { food_id: string | null; recipe_id?: string | null; name_es: string; grams: number; nutrients: Nutrients };
type Option = { name: string; why: string; items: Item[]; totals: Nutrients };
type TomorrowPlan = { activity: string; minutes: number; coach: boolean };
type Res = {
  date: string;
  remaining: { kcal: number; protein_g: number; carbs_g: number };
  tomorrow_plan?: TomorrowPlan | null;
  weekly_buffer?: WeeklyBuffer | null;
  options: Option[];
  reason?: string;
  ai_run_id?: string;
};

const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const PLAN_LABEL: Record<string, string> = {
  natacion: 'natación',
  gimnasio: 'gimnasio',
  casa: 'entreno en casa',
  caminata: 'caminata',
  carrera: 'correr',
  bici: 'bici',
  futbol: 'fútbol',
};

function scaleItem(item: Item, newGrams: number): Item {
  const { grams } = clampGrams(Math.round(newGrams));
  if (grams === item.grams || item.grams <= 0) return item;
  const factor = grams / item.grams;
  const nutrients = Object.fromEntries(
    NUTRIENT_KEYS.map((k) => [k, round1((item.nutrients[k] ?? 0) * factor)]),
  ) as Nutrients;
  return { ...item, grams, nutrients };
}

export function CerrarDia({ onDone = () => {} }: { onDone?: () => void }) {
  const date = queryDate() ?? todayLocal();
  const [res, setRes] = useState<Res | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<number | null>(null);
  const [gramsMap, setGramsMap] = useState<Record<string, number>>({});
  const [haveInput, setHaveInput] = useState('');
  const [have, setHave] = useState('');
  const [cachedBuffer, setCachedBuffer] = useState<WeeklyBuffer | null>(null);

  useEffect(() => {
    let off = false;
    localDb.meta
      .get(`day:${date}`)
      .then((row) => {
        if (off) return;
        const val = row?.value as { weekly_buffer?: WeeklyBuffer | null } | undefined;
        setCachedBuffer(val?.weekly_buffer ?? null);
      })
      .catch(() => {
        if (!off) setCachedBuffer(null);
      });
    return () => {
      off = true;
    };
  }, [date]);

  useEffect(() => {
    let off = false;
    setRes(null);
    setError('');
    apiJson<Res>('/api/suggestions/close-day', {
      method: 'POST',
      body: JSON.stringify({ date, time_local: hhmm(), ...(have ? { have } : {}) }),
    })
      .then((r) => {
        if (off) return;
        setRes(r);
        setGramsMap({});
      })
      .catch((err) => {
        if (off) return;
        const status = (err as { status?: number }).status;
        setError(
          have && status === 409
            ? 'No encontré esos alimentos. Prueba con otros nombres o deja el campo vacío.'
            : status === 429
              ? 'Llegaste al límite de sugerencias de IA de hoy. Registra tu comida con Frecuentes o Buscar.'
              : status === 409
                ? 'Completa tu perfil y registra algunas comidas para que pueda sugerirte.'
                : 'Esta sugerencia necesita conexión. Intenta de nuevo con señal.',
        );
      });
    return () => {
      off = true;
    };
  }, [date, have]);

  function currentItems(o: Option, optIdx: number): Item[] {
    return o.items.map((item, itemIdx) => {
      const edited = gramsMap[`${optIdx}:${itemIdx}`];
      return edited != null ? scaleItem(item, edited) : item;
    });
  }

  function updateGrams(optIdx: number, itemIdx: number, raw: string) {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setGramsMap((prev) => ({ ...prev, [`${optIdx}:${itemIdx}`]: clampGrams(Math.round(parsed)).grams }));
  }

  const [saveError, setSaveError] = useState(false);
  const allergies = useAllergies();
  async function register(o: Option, idx: number) {
    setSaving(idx);
    setSaveError(false);
    const items = currentItems(o, idx);
    const now = new Date();
    const mealId = newId();
    try {
      // Todo o nada: un fallo a la mitad dejaría una comida sin sus alimentos.
      await localDb.transaction('rw', localDb.table('meal'), localDb.table('meal_item'), localDb.outbox, async () => {
        await save('meal', {
          id: mealId,
          local_date: date,
          slot: slotForTime(now.getHours(), now.getMinutes()),
          input_mode: 'manual',
          eaten_at: date === todayLocal() ? now.toISOString() : isoForLocalDate(date, getUserTz()),
          raw_input: `Cerrar el día: ${o.name}`,
          ...(res?.ai_run_id ? { ai_run_id: res.ai_run_id } : {}),
        });
        for (const i of items) {
          await save('meal_item', {
            id: newId(),
            meal_id: mealId,
            food_id: i.food_id ?? null,
            recipe_id: i.recipe_id ?? null,
            grams: i.grams,
            ...i.nutrients,
          });
        }
      });
    } catch {
      setSaving(null);
      setSaveError(true);
      return;
    }
    uxFirstMeal();
    void syncNow().catch(() => undefined);
    onDone();
  }

  const weeklyBuffer = res?.weekly_buffer ?? cachedBuffer;
  const backHref = queryDate() ? `/?date=${queryDate()}` : '/';
  return (
    <main class="screen-enter">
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
          <h1>Cierra tu día</h1>
        </div>
      </header>
      <form
        class="card"
        onSubmit={(e) => {
          e.preventDefault();
          setHave(haveInput.trim());
        }}
      >
        <label>
          ¿Qué tengo hoy?
          <input
            value={haveInput}
            maxLength={300}
            placeholder="huevo, frijoles, tortillas"
            onInput={(e) => setHaveInput((e.target as HTMLInputElement).value)}
          />
        </label>
        <button type="submit" class="btn full" disabled={!res && !error}>
          Proponer con esto
        </button>
      </form>
      <section class="card">
        <DayCompleteToggle date={date} />
      </section>
      {!res && !error && (
        <section class="card empty-progress" aria-busy="true" role="status">
          <Mascot mood="swim" name={getMascotName()} />
          <p>
            <strong>Buscando opciones con lo que sueles comer…</strong>
          </p>
        </section>
      )}
      {error && (
        <section class="card empty-progress">
          <Mascot mood="rest" name={getMascotName()} />
          <p class="error" role="alert">
            {error}
          </p>
          <a class="btn" href={`/comida/nueva${queryDate() ? `?date=${queryDate()}` : ''}`}>
            Registrar comida
          </a>
        </section>
      )}
      {res && res.options.length === 0 && (
        <section class="card empty-progress">
          <Mascot mood={res.reason === 'nada_que_cerrar' ? 'happy' : 'rest'} name={getMascotName()} />
          <p>
            <strong>
              {res.reason === 'nada_que_cerrar'
                ? '¡Ya cubriste tus metas de hoy!'
                : 'No encontré una opción que cierre bien tu día.'}
            </strong>
          </p>
          {res.reason !== 'nada_que_cerrar' && (
            <a class="btn" href={`/comida/nueva${queryDate() ? `?date=${queryDate()}` : ''}`}>
              Registrar comida
            </a>
          )}
        </section>
      )}
      {res && res.options.length > 0 && (
        <>
          {isGentleMode() ? (
            <p class="muted">Estas ideas suman proteína a tu día. Elige lo que se te antoje.</p>
          ) : (
            <p class="muted">
              Te faltan <span class="num">{Math.round(res.remaining.protein_g)}</span> g de proteína y{' '}
              <span class="num">{Math.round(res.remaining.kcal)}</span> kcal.
            </p>
          )}
          {res.tomorrow_plan && res.tomorrow_plan.activity !== 'descanso' && (
            <p class="muted">
              Mañana tienes {PLAN_LABEL[res.tomorrow_plan.activity] ?? res.tomorrow_plan.activity} (
              {res.tomorrow_plan.minutes} min): conviene incluir carbohidratos.
            </p>
          )}
          {!isGentleMode() && weeklyBuffer?.meaningful && weeklyBuffer.message && (
            <WeeklyBufferNote class="muted" message={weeklyBuffer.message} />
          )}
          {saveError && (
            <p class="error" role="alert">
              No se pudo guardar en este teléfono. Inténtalo de nuevo.
            </p>
          )}
          {res.options.map((o, idx) => {
            const items = currentItems(o, idx);
            const totals = sumNutrients(items.map((i) => i.nutrients));
            return (
              <section key={idx} class="card close-option" aria-label={o.name}>
                <h2>{o.name}</h2>
                <p class="muted">{o.why}</p>
                <ul class="close-items">
                  {items.map((i, itemIdx) => (
                    <li key={`${i.food_id ?? i.recipe_id ?? itemIdx}:${itemIdx}`}>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={2000}
                        step={5}
                        class="num"
                        style={{ width: '4.5rem' }}
                        aria-label={`Gramos de ${i.name_es}`}
                        value={i.grams}
                        onInput={(e) => updateGrams(idx, itemIdx, (e.currentTarget as HTMLInputElement).value)}
                      />{' '}
                      g <span>{i.name_es}</span>
                      <AllergenNote name={i.name_es} allergies={allergies} />
                    </li>
                  ))}
                </ul>
                <p class="close-totals">
                  <span class="count-pill">
                    <span class="num">+{Math.round(totals.protein_g)}</span> g proteína
                  </span>{' '}
                  {!isGentleMode() && (
                    <span class="count-pill">
                      <span class="num">{Math.round(totals.kcal)}</span> kcal
                    </span>
                  )}
                </p>
                <button
                  type="button"
                  class="btn primary full"
                  disabled={saving !== null}
                  onClick={() => void register(o, idx)}
                >
                  {saving === idx
                    ? 'Guardando…'
                    : `Registrar como ${SLOT_LABEL[slotForTime(new Date().getHours(), new Date().getMinutes())].toLowerCase()}`}
                </button>
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
