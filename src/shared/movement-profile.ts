export type MovementProfile = 'sedentario' | 'gym' | 'deporte';
export const MOVEMENT_PROFILES: readonly MovementProfile[] = ['sedentario', 'gym', 'deporte'];
export const isMovementProfile = (v: unknown): v is MovementProfile =>
  typeof v === 'string' && (MOVEMENT_PROFILES as readonly string[]).includes(v);

export type DailyGoal =
  | { kind: 'steps'; steps: number; active_min: number }
  | { kind: 'sessions_week'; sessions: number };
export type MovementDefaults = { goal: DailyGoal; home: 'habito' | 'plan' };

const FUERZA = new Set(['gimnasio', 'casa', 'fuerza']);
const LIGERO = new Set(['caminata']);
const categoryOf = (a: string): 'ligero' | 'fuerza' | 'deporte' =>
  FUERZA.has(a) ? 'fuerza' : LIGERO.has(a) ? 'ligero' : 'deporte';

export function inferMovementProfile(activities: readonly string[]): MovementProfile {
  const cats = activities.map(categoryOf);
  if (cats.includes('deporte')) return 'deporte';
  if (cats.includes('fuerza')) return 'gym';
  return 'sedentario';
}

export function movementDefaults(mp: MovementProfile | null, activities: readonly string[]): MovementDefaults {
  const profile = mp ?? inferMovementProfile(activities);
  if (profile === 'sedentario') return { goal: { kind: 'steps', steps: 6000, active_min: 20 }, home: 'habito' };
  return { goal: { kind: 'sessions_week', sessions: 3 }, home: 'plan' };
}

/** Sugiere subir de perfil con ≥2 entrenos de la categoría superior. Nunca baja ni cambia solo. */
export function suggestProfileChange(mp: MovementProfile, recentWorkoutActivities: readonly string[]): MovementProfile | null {
  const cats = recentWorkoutActivities.map(categoryOf);
  const fuerza = cats.filter((c) => c === 'fuerza').length;
  const deporte = cats.filter((c) => c === 'deporte').length;
  const canDeporte = mp !== 'deporte' && deporte >= 2;
  const canGym = mp === 'sedentario' && fuerza >= 2;
  if (canDeporte) return 'deporte';
  if (canGym) return 'gym';
  return null;
}
