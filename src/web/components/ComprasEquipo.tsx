import { useEffect, useState } from 'preact/hooks';
import { gearAdvice, type GearAdvice } from '../../shared/gear-advice';
import { NEED_LABEL, resolveGear } from '../../shared/home-gear';
import { withPlanDose } from '../../shared/plan';
import { GOAL_RANGES, type Goal } from '../../shared/progression';
import { strengthCatalog } from '../../shared/combined-session';
import type { TrainingProfile } from '../../shared/training-profile';
import { weightOut, weightUnit } from '../../shared/units';
import { localDb } from '../db/local';
import { syncNow } from '../db/sync';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { loadLocalContext, loadStartingContext, localYesterdayMuscles } from '../local-context';
import { todayLocal } from '../today';
import { getUnits } from '../units';

const HIDDEN_KEY = 'brazada.gear_hidden';
const HIDDEN_MS = 90 * 86_400_000;

function readHidden(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}') as Record<string, number>;
    return Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < HIDDEN_MS));
  } catch {
    return {};
  }
}
function hide(key: string): void {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify({ ...readHidden(), [key]: Date.now() }));
  } catch {
    /* sin almacenamiento */
  }
}

const listEs = (names: string[]) => new Intl.ListFormat('es', { type: 'conjunction' }).format(names);
const inExercises = (n: number) => `${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}`;

function describe(x: GearAdvice): { title: string; why: string } {
  if (x.kind === 'equipo') {
    const name = x.item === 'ligas' ? 'ligas' : NEED_LABEL[x.item];
    return { title: name[0]!.toUpperCase() + name.slice(1), why: `Agrega ejercicios de ${listEs(x.adds)}.` };
  }
  const s = getUnits();
  const kg = `${weightOut(x.kg, s)} ${weightUnit(s)}`;
  const one = x.equip === 'kettlebell' ? 'kettlebell' : 'mancuerna';
  if (x.kind === 'par')
    return { title: `Otra ${one} de ${kg}`, why: `Completa el par y te sirve en ${inExercises(x.exercises)}.` };
  const pair = x.equip === 'kettlebell' ? `Par de kettlebells de ${kg}` : `Par de ${kg}`;
  return {
    title: x.count === 2 ? pair : `Una ${one} de ${kg}`,
    why: x.estimated
      ? `Para ${x.use} · estimado con tu peso corporal.`
      : `Lo que tienes ya te quedó chico en ${inExercises(x.exercises)}.`,
  };
}

/** Qué conviene comprar según lo que hay y cómo va avanzando. Solo aparece en «Mi equipo». */
export function ComprasEquipo({
  tp,
  busy,
  onHave,
}: {
  tp: TrainingProfile;
  busy: boolean;
  onHave: (x: GearAdvice) => void;
}) {
  const [list, setList] = useState<GearAdvice[]>([]);
  const [noBody, setNoBody] = useState(false);
  const [version, setVersion] = useState(0);

  // Si se abre antes de sincronizar, faltan el peso corporal, los entrenos o el catálogo.
  useEffect(() => {
    let active = true;
    void Promise.allSettled([syncNow(), refreshExerciseCatalog()]).then(() => {
      if (active) setVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const date = todayLocal();
      const { catalog, readiness, constraints, beginner, plan_dose } = await loadLocalContext(
        date,
        await localYesterdayMuscles(date),
      );
      const planned = withPlanDose(constraints, plan_dose);
      const starting = await loadStartingContext(date, { constraints: planned, readiness, beginner });
      const goal = String((await localDb.table('profile').get('profile'))?.goal);
      if (!active) return;
      setNoBody(starting.bodyKg == null && starting.lifts.length === 0);
      setList(
        gearAdvice({
          gear: resolveGear(tp),
          catalog: strengthCatalog(catalog, readiness, constraints, beginner),
          starting,
          sessions: starting.sessions,
          goal: goal in GOAL_RANGES ? (goal as Goal) : 'mantener',
          units: getUnits(),
          constraints: planned,
          hidden: new Set(Object.keys(readHidden())),
        }),
      );
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [tp, version]);

  if (!list.length && !noBody) return null;
  const weights = list.filter((x) => x.kind === 'peso').length;
  return (
    <section class="card" aria-labelledby="eq-compras">
      <h2 id="eq-compras">Qué te conviene comprar</h2>
      <ul class="workouts">
        {list.map((x) => {
          const { title, why } = describe(x);
          return (
            <li key={x.key} class="workout-row">
              <strong>{title}</strong>
              <div class="muted">{why}</div>
              <div class="goal-actions">
                <button
                  type="button"
                  class="btn"
                  disabled={busy}
                  aria-label={`Ya lo tengo: ${title}`}
                  onClick={() => onHave(x)}
                >
                  Ya lo tengo
                </button>
                <button
                  type="button"
                  class="link"
                  aria-label={`No me interesa: ${title}`}
                  onClick={() => {
                    hide(x.key);
                    setVersion((v) => v + 1);
                  }}
                >
                  No me interesa
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {weights === 3 && <p class="muted">Unas ajustables cubrirían los tres.</p>}
      {noBody && (
        <p class="muted">
          <a href="/perfil/cuerpo">Registra tu peso corporal</a> para estimar qué mancuernas te convienen.
        </p>
      )}
    </section>
  );
}
