import type { Progress } from './progress';

/**
 * Gamificación de Tali: XP determinista desde los acumulados de `Progress.totals`
 * (constancia real, sin monedas ni tienda). 6 niveles y 7 accesorios propios.
 */

export type MascotMood = 'happy' | 'swim' | 'rest' | 'hydrated' | 'sleepy' | 'strong' | 'celebrating';
export type MascotGear = 'goggles' | 'coffee' | 'headband' | 'dumbbell' | 'chef' | 'mask' | 'crown';
/** Zona donde va cada accesorio: se lleva como máximo uno por zona. */
export type GearZone = 'cabeza' | 'frente' | 'mano';
/** Elección explícita por zona; `null` es "ninguno" y una zona ausente usa el predeterminado. */
export type GearChoice = Partial<Record<GearZone, MascotGear | null>>;

export type MascotTotals = Pick<Progress['totals'], 'logged_days' | 'workouts' | 'swim_m'> &
  Partial<Pick<Progress['totals'], 'best_streak' | 'week_streak'>>;

/** Niveles por XP acumulada. El umbral de cada nivel es el XP mínimo para llegar a él. */
export const MASCOT_LEVELS = [
  { level: 1, name: 'Chispa', xp: 0 },
  { level: 2, name: 'Brote', xp: 150 },
  { level: 3, name: 'Constante', xp: 400 },
  { level: 4, name: 'En Ritmo', xp: 800 },
  { level: 5, name: 'Sólido', xp: 1500 },
  { level: 6, name: 'Leyenda', xp: 3000 },
] as const;
export const MASCOT_MAX_LEVEL = MASCOT_LEVELS.length;

export const GEAR_ZONES: readonly { zone: GearZone; label: string }[] = [
  { zone: 'cabeza', label: 'Cabeza' },
  { zone: 'frente', label: 'Frente' },
  { zone: 'mano', label: 'Mano' },
];

/** Accesorios en orden de desbloqueo (dibujo SVG propio en Mascot.tsx). */
export const MASCOT_GEAR: readonly {
  gear: MascotGear;
  level: number;
  zone: GearZone;
  label: string;
  optIn?: boolean;
}[] = [
  { gear: 'goggles', level: 2, zone: 'frente', label: 'Lentes de natación' },
  { gear: 'coffee', level: 2, zone: 'mano', label: 'Café de olla' },
  { gear: 'headband', level: 3, zone: 'frente', label: 'Banda deportiva' },
  { gear: 'dumbbell', level: 4, zone: 'mano', label: 'Mini mancuerna' },
  { gear: 'chef', level: 4, zone: 'cabeza', label: 'Gorro de chef' },
  // Tapa los ojos: solo se lleva si la persona lo elige.
  { gear: 'mask', level: 5, zone: 'frente', label: 'Antifaz de descanso', optIn: true },
  { gear: 'crown', level: 6, zone: 'cabeza', label: 'Corona' },
];

/** Accesorios que lleva puestos: la elección de cada zona o, sin ella, el desbloqueado más reciente. */
export function wornGear(level: number, choice: GearChoice): MascotGear[] {
  return GEAR_ZONES.flatMap(({ zone }) => {
    const unlocked = MASCOT_GEAR.filter((g) => g.zone === zone && g.level <= level);
    const chosen = choice[zone];
    if (chosen === null) return [];
    const valid = unlocked.find((g) => g.gear === chosen);
    const worn = valid ?? unlocked.filter((g) => !g.optIn).at(-1);
    return worn ? [worn.gear] : [];
  });
}

/**
 * XP determinista: 2 por día registrado, 5 por entreno, 1 por cada 100 m nadados,
 * 8 por día de la mejor racha y 20 por semana constante. Misma entrada, mismo XP.
 */
export function mascotXp(totals: MascotTotals): number {
  const atLeast0 = (n: number | undefined) => Math.max(0, Math.floor(n ?? 0));
  return (
    2 * atLeast0(totals.logged_days) +
    5 * atLeast0(totals.workouts) +
    Math.floor(Math.max(0, totals.swim_m) / 100) +
    8 * atLeast0(totals.best_streak) +
    20 * atLeast0(totals.week_streak)
  );
}

export type MascotState = {
  level: number;
  name: string;
  /** XP total acumulado. */
  xp: number;
  /** XP necesario para el siguiente nivel; null en el nivel máximo. */
  nextXp: number | null;
  /** Nombre del siguiente nivel; null en el nivel máximo. */
  nextName: string | null;
  /** Avance hacia el siguiente nivel, 0–100 (100 en el nivel máximo). */
  pct: number;
  /** Accesorios desbloqueados hasta el nivel actual. */
  gear: MascotGear[];
  /** Accesorios que se consiguen en el siguiente nivel; vacío en el máximo. */
  nextGear: MascotGear[];
};

export const mascotFor = (totals: MascotTotals): MascotState => mascotFromXp(mascotXp(totals));

export function mascotFromXp(xp: number): MascotState {
  let idx = 0;
  for (let i = 1; i < MASCOT_LEVELS.length; i++) if (xp >= MASCOT_LEVELS[i].xp) idx = i;
  const cur = MASCOT_LEVELS[idx];
  const next = MASCOT_LEVELS[idx + 1] ?? null;
  const pct = next ? Math.min(100, Math.floor(((xp - cur.xp) / (next.xp - cur.xp)) * 100)) : 100;
  return {
    level: cur.level,
    name: cur.name,
    xp,
    nextXp: next ? next.xp : null,
    nextName: next ? next.name : null,
    pct,
    gear: MASCOT_GEAR.filter((g) => g.level <= cur.level).map((g) => g.gear),
    nextGear: next ? MASCOT_GEAR.filter((g) => g.level === next.level).map((g) => g.gear) : [],
  };
}
