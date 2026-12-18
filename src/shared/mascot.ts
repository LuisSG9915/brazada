import type { Progress } from './progress';

/**
 * Gamificación de la mascota: XP determinista desde los acumulados de `Progress.totals`
 * (constancia real, sin monedas ni tienda). 5 niveles y 4 accesorios propios.
 */

export type MascotGear = 'goggles' | 'gorro' | 'toalla' | 'medalla';

export type MascotTotals = Pick<Progress['totals'], 'logged_days' | 'workouts' | 'swim_m'> &
  Partial<Pick<Progress['totals'], 'best_streak' | 'week_streak'>>;

/** Niveles por XP acumulada. El umbral de cada nivel es el XP mínimo para llegar a él. */
export const MASCOT_LEVELS = [
  { level: 1, name: 'Cría', xp: 0 },
  { level: 2, name: 'Exploradora', xp: 150 },
  { level: 3, name: 'Nadadora', xp: 400 },
  { level: 4, name: 'Maratonista', xp: 800 },
  { level: 5, name: 'Leyenda', xp: 1500 },
] as const;

/** Accesorio que se desbloquea al alcanzar cada nivel (dibujo SVG propio en Mascot.tsx). */
export const MASCOT_GEAR = [
  { gear: 'goggles' as const, level: 2, label: 'Lentes de natación' },
  { gear: 'gorro' as const, level: 3, label: 'Gorro de natación' },
  { gear: 'toalla' as const, level: 4, label: 'Toalla' },
  { gear: 'medalla' as const, level: 5, label: 'Medalla' },
];

/**
 * XP determinista: 2 por día registrado, 5 por entreno, 1 por cada 100 m nadados,
 * 8 por día de la mejor racha y 20 por semana constante. Misma entrada, mismo XP.
 */
export function mascotXp(totals: MascotTotals): number {
  const atLeast0 = (n: number | undefined) => Math.max(0, Math.floor(n ?? 0));
  return 2 * atLeast0(totals.logged_days)
    + 5 * atLeast0(totals.workouts)
    + Math.floor(Math.max(0, totals.swim_m) / 100)
    + 8 * atLeast0(totals.best_streak)
    + 20 * atLeast0(totals.week_streak);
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
  /** Accesorio que se consigue en el siguiente nivel; null en el máximo. */
  nextGear: MascotGear | null;
};

export function mascotFor(totals: MascotTotals): MascotState {
  const xp = mascotXp(totals);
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
    nextGear: next ? (MASCOT_GEAR.find((g) => g.level === next.level)?.gear ?? null) : null,
  };
}
