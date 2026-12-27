import { strengthOnly } from './fill-gym';
import { CAREFUL, rangeFor, type GymSession } from './gym-progression';
import {
  availableWeights,
  heldPieces,
  missingFor,
  sameKg,
  weightsFor,
  type HomeGear,
  type Need,
  type ResolvedGear,
  type Weights,
} from './home-gear';
import { addDays } from './dates';
import { MUSCLE_GROUPS, muscleOf } from './muscle-group';
import { MIN_HOME_REPS, canReach, e1rmWithRir, mainSets, nextGymPrescription, type Goal } from './progression';
import type { DerivedConstraints } from './readiness';
import { estimated1rm, repsWith, type StartingContext } from './starting-weight';
import { weightIn, type UnitSystem } from './units';
import type { CatalogExercise } from './workout-templates';

type Equip = 'mancuernas' | 'kettlebell';
export type GearItem = Exclude<Need, 'no_en_casa'> | 'ligas';
export type GearAdvice =
  | { key: string; kind: 'par'; equip: Equip; kg: number; exercises: number }
  | {
      key: string;
      kind: 'peso';
      equip: Equip;
      kg: number;
      count: 1 | 2;
      exercises: number;
      /** Sin historial: sale del peso inicial estimado. */
      estimated: boolean;
      /** Para qué sirve un peso estimado. */
      use?: 'músculos chicos' | 'hombro y brazos' | 'piernas y pecho';
    }
  | { key: string; kind: 'equipo'; item: GearItem; adds: string[] };

/*
 * Qué conviene comprar. Los umbrales son criterio propio y prudente, no una tabla validada.
 */
const MAX_ADVICE = 3;
const RECENT_DAYS = 56;
/** Pesos que se venden sueltos. */
const COMMON_KG = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25];
const COMMON_LB = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const REFERENCES = [
  ['ex_curl_martillo', 'músculos chicos'],
  ['fx_Dumbbell_Shoulder_Press', 'hombro y brazos'],
  ['fx_Dumbbell_Squat', 'piernas y pecho'],
] as const;
/** Dosis con que se elige un primer peso. */
const FIRST = { reps: 10, rir: 2 };
/** Un peso que ya tiene y queda cerca del estimado sirve igual. */
const CLOSE = 0.75;
/** Con menos ejercicios nuevos no vale la compra. */
const MIN_ADDS = 2;
const TOO_MANY_REPS = 30;
const LAST_SESSIONS = 3;

type Args = {
  gear: ResolvedGear;
  catalog: CatalogExercise[];
  starting: StartingContext;
  sessions: Map<string, GymSession[]>;
  goal: Goal;
  units: UnitSystem;
  constraints: DerivedConstraints;
  hidden: ReadonlySet<string>;
};
/** Un ejercicio con peso que hace en estos días. */
type Lift = {
  ex: CatalogExercise;
  equip: Equip;
  pieces: 1 | 2;
  oneRm: number;
  rir: number;
  stuck: boolean;
};

const commonWeights = (units: UnitSystem) =>
  units === 'imperial' ? COMMON_LB.map((lb) => weightIn(lb, 'imperial')) : COMMON_KG;

function recentLifts(a: Args): Lift[] {
  const since = addDays(a.starting.date, -RECENT_DAYS);
  const byId = new Map(a.catalog.map((e) => [e.id, e]));
  return [...a.sessions].flatMap(([id, list]): Lift[] => {
    const ex = byId.get(id);
    const last = list[0];
    if (!ex || (ex.place !== 'mancuernas' && ex.place !== 'kettlebell') || !last || last.date < since) return [];
    const { weight } = mainSets(last.sets);
    if (weight == null) return [];
    const pieces = heldPieces(id);
    // Que falte el banco no se arregla con otro peso.
    if (missingFor(ex, { ...a.gear, dumbbells: NONE, kettlebells: NONE }).length) return [];
    const avail = weightsFor(ex, a.gear);
    const range = rangeFor(a.goal, id, ex);
    // Varias sesiones con el mismo peso: una más pesada no debe quitar la recomendación de ayer.
    const same = list
      .slice(0, LAST_SESSIONS)
      .filter((s) => s.date >= since)
      .map((s) => ({ all: s.sets, main: mainSets(s.sets) }))
      .filter((s) => s.main.weight != null && sameKg(s.main.weight, weight));
    const stuck =
      range !== CAREFUL &&
      Boolean(avail?.length) &&
      same.some(
        (s) =>
          nextGymPrescription({ goal: a.goal, place: ex.place!, last: s.all, holdProgress: false, range, avail })
            .capped,
      );
    const oneRm = Math.max(
      ...same.map((s) => s.main.sets.reduce((sum, x) => sum + e1rmWithRir(x), 0) / s.main.sets.length),
    );
    // En el gimnasio levanta mucho más: con lo de casa ni las series largas le cuestan.
    const top = avail?.at(-1);
    const tooLight = range !== CAREFUL && top != null && repsWith(oneRm, top, range.rir) > TOO_MANY_REPS;
    return [{ ex, equip: ex.place, pieces, oneRm, rir: range.rir, stuck: stuck || tooLight }];
  });
}
const NONE: Weights = { fixed: [], adjustable: null };

/** Con ese peso, este ejercicio vuelve a avanzar o por fin se puede hacer. `now`: ya, sin esperar más repeticiones. */
function helps(l: Lift, kg: number, avail: number[] | undefined, now: boolean): boolean {
  if (avail && avail.length === 0) return repsWith(l.oneRm, kg, l.rir) >= MIN_HOME_REPS;
  if (!l.stuck || !avail?.length) return false;
  const under = avail.findLast((w) => w < kg && !sameKg(w, kg));
  if (under == null || avail.some((w) => sameKg(w, kg))) return false;
  return now ? repsWith(l.oneRm, kg, l.rir) >= MIN_HOME_REPS : canReach(under, kg, l.rir);
}

function pairAdvice(a: Args, lifts: Lift[]): GearAdvice[] {
  return (['mancuernas', 'kettlebell'] as const)
    .flatMap((equip) =>
      (equip === 'mancuernas' ? a.gear.dumbbells : a.gear.kettlebells).fixed
        .filter((f) => f.count === 1 && !availableWeights(a.gear, equip, 2)?.some((w) => sameKg(w, f.kg)))
        .map((f) => ({
          key: `par:${equip}:${f.kg}`,
          kind: 'par' as const,
          equip,
          kg: f.kg,
          exercises: lifts.filter(
            (l) => l.equip === equip && l.pieces === 2 && helps(l, f.kg, weightsFor(l.ex, a.gear), true),
          ).length,
        })),
    )
    .filter((x) => x.exercises > 0 && !a.hidden.has(x.key))
    .sort((x, y) => y.exercises - x.exercises || y.kg - x.kg)
    .slice(0, 1);
}

function nextWeight(a: Args, lifts: Lift[]): GearAdvice[] {
  const options = (['mancuernas', 'kettlebell'] as const).flatMap((equip) => {
    const owned = availableWeights(a.gear, equip, 1) ?? [];
    return commonWeights(a.units)
      .filter((kg) => !owned.some((w) => sameKg(w, kg)))
      .flatMap((kg) =>
        [true, false].map((now) => {
          const helped = lifts.filter((l) => l.equip === equip && helps(l, kg, weightsFor(l.ex, a.gear), now));
          const count = helped.some((l) => l.pieces === 2) ? (2 as const) : (1 as const);
          return { equip, kg, now, count, exercises: helped.length, key: `peso:${equip}:${kg}x${count}` };
        }),
      );
  });
  return options
    .filter((o) => o.exercises > 0 && !a.hidden.has(o.key))
    .sort(
      (x, y) =>
        Number(y.now) - Number(x.now) ||
        y.exercises - x.exercises ||
        // Si ya puede con varios, el mayor dura más; si aún no, el más cercano se alcanza antes.
        (x.now ? y.kg - x.kg : x.kg - y.kg),
    )
    .slice(0, 1)
    .map(({ now: _n, ...o }) => ({ ...o, kind: 'peso' as const, estimated: false }));
}

function firstWeights(a: Args): GearAdvice[] {
  const owned = availableWeights(a.gear, 'mancuernas', 2) ?? [];
  const { gear: _g, ...plain } = a.starting;
  const out: Extract<GearAdvice, { kind: 'peso' }>[] = [];
  for (const [id, use] of REFERENCES) {
    const oneRm = estimated1rm(id, plain);
    if (oneRm == null) continue;
    const target = oneRm / (1 + (FIRST.reps + FIRST.rir) / 30);
    if (owned.some((w) => w <= target + 0.03 && w >= target * CLOSE)) continue;
    const kg = commonWeights(a.units).findLast((w) => w <= target);
    if (kg == null || out.some((o) => o.kg === kg) || owned.some((w) => sameKg(w, kg))) continue;
    const key = `peso:mancuernas:${kg}x2`;
    if (!a.hidden.has(key))
      out.push({ key, kind: 'peso', equip: 'mancuernas', kg, count: 2, exercises: 0, estimated: true, use });
  }
  return out.sort((x, y) => x.kg - y.kg);
}

/** El inventario con ese equipo de más. */
function withItem(g: ResolvedGear, item: GearItem): ResolvedGear {
  if (item === 'banco_plano') return { ...g, bench: 'plano' };
  if (item === 'banco_inclinable') return { ...g, bench: 'inclinable' };
  if (item === 'ligas') return { ...g, places: new Set([...g.places, 'ligas']) };
  const ball = item === 'pelota_grande' || item === 'balon';
  return { ...g, extras: [...g.extras, item], places: ball ? new Set([...g.places, 'pelota']) : g.places };
}

function itemAdvice(a: Args): GearAdvice[] {
  const strength = a.catalog.filter((e) => strengthOnly(e) && muscleOf(e));
  const can = strength.filter((e) => !missingFor(e, a.gear).length);
  const options = new Map(MUSCLE_GROUPS.map(([g]) => [g, can.filter((e) => muscleOf(e) === g).length]));
  const items: GearItem[] = [
    // El inclinable también sirve de plano.
    ...(a.gear.bench === 'inclinable' ? [] : ['banco_inclinable' as const]),
    ...(a.gear.places.has('ligas') ? (['anclaje'] as const) : (['ligas'] as const)),
    'cajon',
    'rueda',
    'pelota_grande',
    'balon',
  ];
  return items
    .filter((item) => !a.gear.extras.includes(item as never) && !a.hidden.has(`equipo:${item}`))
    .map((item) => {
      const next = withItem(a.gear, item);
      const added = strength.filter((e) => missingFor(e, a.gear).length && !missingFor(e, next).length);
      const byGroup = MUSCLE_GROUPS.map(([g, label]) => ({
        label: label.toLowerCase(),
        n: added.filter((e) => muscleOf(e) === g).length,
        // Vale más donde hay menos de dónde escoger.
        worth: added.filter((e) => muscleOf(e) === g).length / (1 + options.get(g)!),
      })).filter((x) => x.n > 0);
      return {
        item,
        n: added.length,
        worth: byGroup.reduce((sum, x) => sum + x.worth, 0),
        adds: byGroup.sort((x, y) => y.worth - x.worth).map((x) => x.label),
      };
    })
    .filter((x) => x.n >= MIN_ADDS)
    .sort((x, y) => y.worth - x.worth)
    .map(({ item, adds }) => ({ key: `equipo:${item}`, kind: 'equipo' as const, item, adds: adds.slice(0, 3) }));
}

/** Hasta tres compras: completar un par, el siguiente peso y equipo. */
export function gearAdvice(a: Args): GearAdvice[] {
  const lifts = recentLifts(a);
  // Con dolor o en descarga no es momento de levantar más.
  const heavier = !a.starting.reduce.pain && !a.starting.reduce.deload && !a.constraints.codes.includes('descarga');
  // Sin pesos capturados, su historial solo afina la estimación.
  const captured = availableWeights(a.gear, 'mancuernas', 1) != null;
  const weights = !heavier ? [] : lifts.length && captured ? nextWeight(a, lifts) : firstWeights(a);
  return [...pairAdvice(a, lifts), ...weights, ...itemAdvice(a)].slice(0, MAX_ADVICE);
}

/** El equipo guardado con esa compra ya hecha. */
export function withAdvice(
  g: { casa: string[]; casa_detalle: HomeGear },
  x: GearAdvice,
): { casa: string[]; casa_detalle: HomeGear } {
  const mark = (item: string) => (g.casa.includes(item) ? g.casa : [...g.casa, item]);
  const d = g.casa_detalle;
  if (x.kind === 'equipo') {
    if (x.item === 'ligas') return { ...g, casa: mark('ligas') };
    if (x.item === 'banco_plano' || x.item === 'banco_inclinable')
      return { ...g, casa_detalle: { ...d, bench: x.item === 'banco_plano' ? 'plano' : 'inclinable' } };
    const extras = d.extras.includes(x.item) ? d.extras : [...d.extras, x.item];
    const ball = x.item === 'pelota_grande' || x.item === 'balon';
    return { casa: ball ? mark('pelota') : g.casa, casa_detalle: { ...d, extras } };
  }
  const key = x.equip === 'mancuernas' ? 'dumbbells' : 'kettlebells';
  const count = x.kind === 'par' ? 2 : x.count;
  const fixed = [...d[key].fixed.filter((f) => !sameKg(f.kg, x.kg)), { kg: x.kg, count }].sort((p, q) => p.kg - q.kg);
  return { casa: mark(x.equip), casa_detalle: { ...d, [key]: { ...d[key], fixed } } };
}
