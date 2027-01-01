import { addDays, formatShortDateEs, weekOf } from './dates';
import { MUSCLE_GROUPS, muscleOf, type MuscleGroup, type WorkoutRow } from './exercise-library';
import { isStrengthSet } from './strength';

export type MusclePeriod = 'day' | 'week' | 'month';
export type HeatLevel = 0 | 1 | 2 | 3;

export type GymSetLike = {
  workout_id: string;
  exercise_id: string;
  reps?: number | null;
  duration_s?: number | null;
  block?: string | null;
  deleted_at?: string | null;
};

export type SwimSetLike = {
  workout_id: string;
  reps?: number | null;
  distance_m?: number | null;
  stroke?: string | null;
  block?: string | null;
  deleted_at?: string | null;
};

export type ExerciseInfo = {
  id: string;
  name: string;
  muscle_groups: string[] | string;
};

export type MuscleEntry = {
  id: MuscleGroup;
  label: string;
  /** Series de pesas hechas, cada una en el músculo principal de su ejercicio (igual que en Progreso). */
  series: number;
  /** Trabajo equivalente (pesas, natación y cardio, también músculos de apoyo): color y proporción del mapa. */
  load: number;
  sessions: number;
  level: HeatLevel;
  lastDate: string | null;
  exercises: string[];
  note: string;
};

export type MuscleSnapshot = {
  period: MusclePeriod;
  offset: 0 | 1;
  label: string;
  from: string;
  to: string;
  /** Todas las series de pesas, incluidas las de `otherSets`. */
  totalSeries: number;
  /** Series cuyo músculo principal no es ninguno de los siete (Progreso las llama «Otros»). */
  otherSets: number;
  touchedGroups: number;
  pace: string;
  taliBubble: string;
  muscles: Record<MuscleGroup, MuscleEntry>;
};

export const HEAT_LEVEL_LABELS: Record<HeatLevel, string> = {
  0: 'Descanso',
  1: 'Suave',
  2: 'En ritmo',
  3: 'Muy trabajado',
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

const GROUP_MAP: Record<string, MuscleGroup> = {
  pecho: 'pecho',
  pectoral: 'pecho',
  pectorales: 'pecho',
  espalda: 'espalda',
  dorsal: 'espalda',
  dorsales: 'espalda',
  trapecio: 'espalda',
  'espalda baja': 'espalda',
  lumbar: 'espalda',
  cuello: 'espalda',
  hombro: 'hombro',
  hombros: 'hombro',
  deltoides: 'hombro',
  brazo: 'brazo',
  brazos: 'brazo',
  biceps: 'brazo',
  triceps: 'brazo',
  antebrazo: 'brazo',
  pierna: 'pierna',
  piernas: 'pierna',
  cuadriceps: 'pierna',
  femoral: 'pierna',
  isquiotibiales: 'pierna',
  pantorrilla: 'pierna',
  pantorrillas: 'pierna',
  aductores: 'pierna',
  gluteo: 'gluteo',
  gluteos: 'gluteo',
  abductores: 'gluteo',
  core: 'core',
  abdomen: 'core',
  abdominales: 'core',
  oblicuos: 'core',
};

function rawGroups(raw: string[] | string | null | undefined): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.filter((item): item is string => typeof item === 'string');
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed.filter((item): item is string => typeof item === 'string');
      else list = raw.split(',');
    } catch {
      list = raw.split(',');
    }
  }
  return list;
}

export function normalizeMuscleGroups(raw: string[] | string | null | undefined): MuscleGroup[] {
  const seen = new Set<MuscleGroup>();
  for (const name of rawGroups(raw)) {
    const mapped = GROUP_MAP[fold(name)];
    if (mapped) seen.add(mapped);
  }
  return [...seen];
}

function monthNameEs(ym: string): string {
  const name = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', month: 'long' }).format(
    new Date(`${ym}-01T00:00:00Z`),
  );
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function lastDayOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function prevMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

export function periodWindow(
  today: string,
  period: MusclePeriod,
  offset: 0 | 1,
): { from: string; to: string; label: string } {
  if (period === 'day') {
    const d = offset === 0 ? today : addDays(today, -1);
    const prefix = offset === 0 ? 'Hoy' : 'Ayer';
    return { from: d, to: d, label: `${prefix} · ${formatShortDateEs(d)}` };
  }
  if (period === 'week') {
    const anchor = offset === 0 ? today : addDays(today, -7);
    const days = weekOf(anchor);
    const from = days[0];
    const to = days[6];
    const prefix = offset === 0 ? 'Esta semana' : 'Semana pasada';
    return { from, to, label: `${prefix} · ${formatShortDateEs(from)}–${formatShortDateEs(to)}` };
  }
  const ym = offset === 0 ? today.slice(0, 7) : prevMonth(today.slice(0, 7));
  const prefix = offset === 0 ? 'Este mes' : 'Mes pasado';
  return { from: `${ym}-01`, to: lastDayOfMonth(ym), label: `${prefix} · ${monthNameEs(ym)}` };
}

export function heatLevelFor(series: number, period: MusclePeriod): HeatLevel {
  if (series <= 0) return 0;
  if (period === 'day') return series <= 2 ? 1 : series <= 5 ? 2 : 3;
  if (period === 'week') return series <= 4 ? 1 : series <= 10 ? 2 : 3;
  return series <= 12 ? 1 : series <= 28 ? 2 : 3;
}

const SWIM_WEIGHTS: Record<string, Partial<Record<MuscleGroup, number>>> = {
  patada: { pierna: 1, core: 0.5 },
  pull: { espalda: 1, hombro: 0.75, brazo: 0.5 },
  pecho: { pecho: 0.85, pierna: 0.75, espalda: 0.5, hombro: 0.5 },
  dorso: { espalda: 1, hombro: 0.75, core: 0.5, pierna: 0.5 },
  mariposa: { espalda: 1, hombro: 0.85, core: 0.75, pecho: 0.5 },
  default: { espalda: 1, hombro: 0.75, core: 0.5, brazo: 0.4, pierna: 0.4 },
};

const ACTIVITY_LABELS: Record<string, string> = {
  caminata: 'Caminata',
  carrera: 'Carrera',
  bici: 'Bici',
  futbol: 'Fútbol',
  cardio: 'Cardio',
  natacion: 'Alberca',
  fuerza: 'Pesas',
  casa: 'Casa',
  otro: 'Movimiento',
};

function calmNote(
  label: string,
  level: HeatLevel,
  lastDate: string | null,
  today: string,
  period: MusclePeriod,
): string {
  const when =
    lastDate == null
      ? ''
      : lastDate === today
        ? 'Hoy'
        : lastDate === addDays(today, -1)
          ? 'Ayer'
          : `El ${formatShortDateEs(lastDate)}`;

  if (level === 0) {
    return period === 'day'
      ? `${label} en descanso hoy. Ideal si te apetece moverlo con calma otro día.`
      : `${label} tuvo espacio para descansar en este periodo. Cuando quieras, unos minutos suaves le sientan bien.`;
  }
  if (level === 1) {
    return `${when ? `${when} con ` : ''}activación suave en ${label.toLowerCase()}. Se siente ligero y con buen margen.`;
  }
  if (level === 2) {
    return `${when ? `${when} ` : ''}en buen ritmo para ${label.toLowerCase()}. Puedes mantenerlo o alternar con otro grupo.`;
  }
  return `${when ? `${when} ` : ''}bastante presente en ${label.toLowerCase()}. Un día tranquilo o de movilidad le va muy bien.`;
}

function buildPace(touched: number): string {
  if (touched === 0) return 'En pausa';
  if (touched >= 5) return 'Equilibrado';
  if (touched >= 3) return 'En ritmo';
  return 'Tranquilo';
}

function buildBubble(period: MusclePeriod, offset: 0 | 1, muscles: Record<MuscleGroup, MuscleEntry>): string {
  const periodPhrase =
    period === 'day'
      ? offset === 0
        ? 'hoy'
        : 'ayer'
      : period === 'week'
        ? offset === 0
          ? 'esta semana'
          : 'la semana pasada'
        : offset === 0
          ? 'este mes'
          : 'el mes pasado';

  if (MUSCLE_GROUPS.every(([id]) => muscles[id].load === 0)) {
    return `Sin sesiones registradas ${periodPhrase}. Descansar también es parte del ritmo; cuando te apetezca, aquí te acompaño.`;
  }

  const ranked = MUSCLE_GROUPS.map(([id]) => muscles[id]).sort((a, b) => b.load - a.load);
  const top = ranked.filter((m) => m.load > 0).slice(0, 2);
  const quiet = ranked.filter((m) => m.load === 0).slice(0, 2);

  if (quiet.length >= 2) {
    const topTxt = top.map((m) => m.label).join(' y ');
    const quietTxt = quiet.map((m) => m.label).join(' o ');
    return `${periodPhrase.charAt(0).toUpperCase() + periodPhrase.slice(1)} moviste más ${topTxt}; si te apetece, un poco de ${quietTxt} equilibra el resto.`;
  }
  if (top.length === 2) {
    return `Buen equilibrio ${periodPhrase}, con protagonismo en ${top[0].label} y ${top[1].label}. Ve a tu propio ritmo.`;
  }
  return `${periodPhrase.charAt(0).toUpperCase() + periodPhrase.slice(1)} cuidaste ${top[0].label}. Sin prisa, cada sesión suma.`;
}

export function computeMuscleSnapshot(input: {
  today: string;
  period: MusclePeriod;
  offset: 0 | 1;
  workouts: WorkoutRow[];
  gymSets: GymSetLike[];
  swimSets: SwimSetLike[];
  exercises: ExerciseInfo[];
}): MuscleSnapshot {
  const { today, period, offset, workouts, gymSets, swimSets, exercises } = input;
  const win = periodWindow(today, period, offset);
  const activeWorkouts = workouts.filter((w) => !w.deleted_at && w.local_date >= win.from && w.local_date <= win.to);
  const byId = new Map(activeWorkouts.map((w) => [w.id, w]));
  const exMap = new Map(exercises.map((e) => [e.id, e]));

  const raw: Record<
    MuscleGroup,
    {
      weight: number;
      sets: number;
      sessions: Set<string>;
      lastDate: string | null;
      chips: Map<string, number>;
    }
  > = {
    pecho: { weight: 0, sets: 0, sessions: new Set(), lastDate: null, chips: new Map() },
    espalda: { weight: 0, sets: 0, sessions: new Set(), lastDate: null, chips: new Map() },
    hombro: { weight: 0, sets: 0, sessions: new Set(), lastDate: null, chips: new Map() },
    brazo: { weight: 0, sets: 0, sessions: new Set(), lastDate: null, chips: new Map() },
    pierna: { weight: 0, sets: 0, sessions: new Set(), lastDate: null, chips: new Map() },
    gluteo: { weight: 0, sets: 0, sessions: new Set(), lastDate: null, chips: new Map() },
    core: { weight: 0, sets: 0, sessions: new Set(), lastDate: null, chips: new Map() },
  };

  const addContribution = (group: MuscleGroup, amount: number, w: WorkoutRow, chip: string, sets = 0) => {
    const slot = raw[group];
    slot.weight += amount;
    slot.sessions.add(w.id);
    if (!slot.lastDate || w.local_date > slot.lastDate) slot.lastDate = w.local_date;
    slot.sets += sets;
    slot.chips.set(chip, (slot.chips.get(chip) ?? 0) + sets);
  };

  let otherSets = 0;
  const gymByWorkout = new Map<string, GymSetLike[]>();
  for (const s of gymSets) {
    if (s.deleted_at || !byId.has(s.workout_id)) continue;
    const list = gymByWorkout.get(s.workout_id) ?? [];
    list.push(s);
    gymByWorkout.set(s.workout_id, list);
  }

  const swimByWorkout = new Map<string, SwimSetLike[]>();
  for (const s of swimSets) {
    if (s.deleted_at || !byId.has(s.workout_id)) continue;
    const list = swimByWorkout.get(s.workout_id) ?? [];
    list.push(s);
    swimByWorkout.set(s.workout_id, list);
  }

  for (const w of activeWorkouts) {
    if (w.kind === 'gym') {
      const sets = gymByWorkout.get(w.id) ?? [];
      if (sets.length === 0) {
        const eq = Math.max(1, Math.min(3, Math.round((Number(w.duration_min) || 30) / 20)));
        const chip = `${w.title?.trim() || 'Pesas'} · ${Math.round(Number(w.duration_min) || 0)} min`;
        addContribution('espalda', eq * 0.6, w, chip);
        addContribution('pierna', eq * 0.6, w, chip);
        addContribution('pecho', eq * 0.5, w, chip);
        continue;
      }
      for (const s of sets) {
        const ex = exMap.get(s.exercise_id);
        const groups = normalizeMuscleGroups(ex?.muscle_groups);
        const main = muscleOf({ muscle_groups: rawGroups(ex?.muscle_groups) });
        const counts = isStrengthSet(s);
        if (counts && !main) otherSets += 1;
        if (groups.length === 0) continue;
        const chip = ex?.name || 'Ejercicio';
        if (counts && main) addContribution(main, 0, w, chip, 1);
        addContribution(groups[0], 1, w, chip);
        for (let i = 1; i < groups.length; i++) {
          addContribution(groups[i], 0.5, w, chip);
        }
      }
      continue;
    }

    if (w.kind === 'swim') {
      const sets = swimByWorkout.get(w.id) ?? [];
      const dist =
        Number(w.distance_m) || sets.reduce((sum, s) => sum + (Number(s.reps) || 1) * (Number(s.distance_m) || 0), 0);
      const mins = Math.round(Number(w.duration_min) || 0);
      const chip = dist > 0 ? `Natación · ${dist.toLocaleString('es-MX')} m` : `Alberca · ${mins || 30} min`;

      if (sets.length > 0) {
        const unitWeight = Math.max(0.5, Math.min(1.5, sets.length > 8 ? 0.5 : 1));
        for (const s of sets) {
          const stroke = s.stroke ? fold(s.stroke) : 'default';
          const weights = SWIM_WEIGHTS[stroke] ?? SWIM_WEIGHTS.default;
          const setChip =
            s.stroke && s.distance_m ? `Alberca ${s.stroke} · ${(Number(s.reps) || 1) * Number(s.distance_m)} m` : chip;
          for (const [g, wt] of Object.entries(weights) as [MuscleGroup, number][]) {
            addContribution(g, unitWeight * wt, w, setChip);
          }
        }
      } else {
        const eq = Math.max(1, Math.min(6, Math.round((dist || mins * 30) / 350)));
        const stroke = w.stroke ? fold(w.stroke) : 'default';
        const weights = SWIM_WEIGHTS[stroke] ?? SWIM_WEIGHTS.default;
        for (const [g, wt] of Object.entries(weights) as [MuscleGroup, number][]) {
          addContribution(g, eq * wt, w, chip);
        }
      }
      continue;
    }

    // Cardio / otras actividades
    const act = w.activity ? fold(w.activity) : 'otro';
    const mins = Math.round(Number(w.duration_min) || 0);
    const label = ACTIVITY_LABELS[act] ?? 'Movimiento';
    const chip = mins > 0 ? `${label} · ${mins} min` : label;
    const eq = Math.max(1, Math.min(5, Math.round((mins || 20) / 12)));
    if (['caminata', 'carrera', 'bici', 'futbol', 'cardio'].includes(act)) {
      addContribution('pierna', eq, w, chip);
      addContribution('gluteo', eq * 0.5, w, chip);
      addContribution('core', eq * 0.35, w, chip);
    } else {
      addContribution('core', eq * 0.5, w, chip);
      addContribution('pierna', eq * 0.5, w, chip);
    }
  }

  const muscles = {} as Record<MuscleGroup, MuscleEntry>;
  let totalSeries = otherSets;
  let touchedGroups = 0;

  for (const [id, label] of MUSCLE_GROUPS) {
    const slot = raw[id];
    const load = slot.weight > 0 ? Math.max(1, Math.round(slot.weight)) : 0;
    const series = slot.sets;
    const level = heatLevelFor(load, period);
    const exercisesList = [...slot.chips.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => (count > 1 && !name.includes('·') ? `${name} · ${count} series` : name));

    totalSeries += series;
    if (load > 0) touchedGroups += 1;
    muscles[id] = {
      id,
      label,
      series,
      load,
      sessions: slot.sessions.size,
      level,
      lastDate: slot.lastDate,
      exercises: exercisesList,
      note: calmNote(label, level, slot.lastDate, today, period),
    };
  }

  return {
    period,
    offset,
    label: win.label,
    from: win.from,
    to: win.to,
    totalSeries,
    otherSets,
    touchedGroups,
    pace: buildPace(touchedGroups),
    taliBubble: buildBubble(period, offset, muscles),
    muscles,
  };
}
