import type { KcalRange } from './kcal-range';

/** Decisiones de la cabecera de Hoy: momento del cielo, elementos del diorama y kcal de la banda. */

export type SceneTime = 'dawn' | 'afternoon' | 'night';
export type SceneProps = { food: boolean; workout: boolean; recovery: boolean };

export function sceneTime(hour: number, isToday: boolean): SceneTime {
  if (!isToday) return 'afternoon';
  if (hour >= 5 && hour < 12) return 'dawn';
  return hour >= 12 && hour < 19 ? 'afternoon' : 'night';
}

type SceneDay = {
  meals?: readonly unknown[];
  workouts?: readonly unknown[];
  wellness?: { hooper?: number | null; mood?: number | null; fatigue?: number | null; stress?: number | null } | null;
};

/** El descanso cuenta con algo que la persona reportó; el sueño del reloj por sí solo no. */
export function sceneProps({ meals, workouts, wellness: w }: SceneDay): SceneProps {
  return {
    food: !!meals?.length,
    workout: !!workouts?.length,
    recovery: [w?.hooper, w?.mood, w?.fatigue, w?.stress].some((v) => v != null),
  };
}

/** `range` solo si el día tiene un rango ancho; si la meta cae dentro, una cifra exacta engañaría. */
export function kcalBand(
  consumed: number,
  target: number | null,
  range: KcalRange | null,
): { value: string; label: string } {
  const show = (n: number) => (range ? `≈${Math.round(n / 50) * 50}` : String(Math.round(n)));
  if (target == null) return { value: show(consumed), label: 'kcal consumidas' };
  if (range && range.low <= target && target <= range.high) return { value: 'Cerca', label: 'de tu meta de kcal' };
  const left = target - consumed;
  if (left >= 0) return { value: show(left), label: 'kcal restantes' };
  return { value: show(-left).replace(/(\d+)/, '+$1'), label: 'kcal sobre la meta' };
}
