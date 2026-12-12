export type ProgressDay = { date: string; kcal: number; protein_g: number; meals: number; workouts: number };
export type Progress = {
  end: string;
  /** Una entrada por día, en orden ascendente y sin huecos, que termina en `end`. */
  days: ProgressDay[];
  targets: { kcal: number; protein_g: number } | null;
  weights: { date: string; kg: number }[];
  /** Acumulados de toda la vida del usuario, para las insignias. */
  totals: { logged_days: number; workouts: number; swim_m: number };
};

/** Días seguidos con al menos una comida. Si hoy aún no hay registro, la racha cuenta desde ayer. */
export function currentStreak(days: ProgressDay[]): number {
  let i = days.length - 1;
  if (i >= 0 && days[i].meals === 0) i--;
  let n = 0;
  for (; i >= 0 && days[i].meals > 0; i--) n++;
  return n;
}

export function bestStreak(days: ProgressDay[]): number {
  let best = 0, run = 0;
  for (const d of days) { run = d.meals > 0 ? run + 1 : 0; if (run > best) best = run; }
  return best;
}

export type Badge = { id: string; label: string; hint: string; earned: boolean };

export function badgesFor(p: Progress): Badge[] {
  const best = Math.max(bestStreak(p.days), currentStreak(p.days));
  return [
    { id: 'first-meal', label: 'Primera comida', hint: 'Registra una comida', earned: p.totals.logged_days >= 1 },
    { id: 'streak-3', label: '3 días seguidos', hint: 'Registra comidas 3 días seguidos', earned: best >= 3 },
    { id: 'streak-7', label: 'Semana completa', hint: 'Registra comidas 7 días seguidos', earned: best >= 7 },
    { id: 'streak-14', label: 'Dos semanas', hint: 'Registra comidas 14 días seguidos', earned: best >= 14 },
    { id: 'first-workout', label: 'Primer entreno', hint: 'Registra un entreno', earned: p.totals.workouts >= 1 },
    { id: 'workouts-10', label: '10 entrenos', hint: 'Registra 10 entrenos', earned: p.totals.workouts >= 10 },
    { id: 'swim-1k', label: 'Primer km nadado', hint: 'Suma 1 000 m de natación', earned: p.totals.swim_m >= 1000 },
  ];
}

/** Promedio móvil centrado para suavizar el ruido diario del peso. */
export function smoothWeights(w: { date: string; kg: number }[], radius = 1): { date: string; kg: number }[] {
  return w.map((p, i) => {
    const slice = w.slice(Math.max(0, i - radius), i + radius + 1);
    return { date: p.date, kg: Math.round((slice.reduce((s, x) => s + x.kg, 0) / slice.length) * 10) / 10 };
  });
}
