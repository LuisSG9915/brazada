/**
 * Widget Android de inicio: la app le manda el estado del día como JSON; el lado nativo
 * lo guarda en SharedPreferences y el widget solo lo espeja (no sincroniza ni lee Health
 * Connect). Función pura y probada; la llamada nativa vive en `src/web/widget.ts`.
 */

import { MASCOT_MAX_LEVEL, type MascotGear, type MascotMood } from './mascot';

export type WidgetEnergyLevel = 'alta' | 'normal' | 'baja';

export type WidgetInput = {
  date: string;
  /** Zona horaria de la persona: con ella el widget sabe cuándo termina `date`. */
  tz: string;
  /** kcal restantes (puede ser negativo si ya se pasó la meta); null sin meta. */
  kcalRemaining: number | null;
  proteinRemainingG: number | null;
  waterMl: number;
  waterTargetMl: number | null;
  streak: number;
  /** Nivel de la mascota (1–6). */
  mascotLevel: number;
  energyScore: number | null;
  energyLevel: WidgetEnergyLevel | null;
  /** Metas del día: con lo restante dan el avance de cada barra. */
  kcalTarget: number | null;
  proteinTargetG: number | null;
  /** Ánimo de Tali en Hoy y accesorios que lleva puestos. */
  mood: MascotMood;
  gear: readonly MascotGear[];
  /** Modo suave (cribado positivo): sin kcal ni racha en el widget. */
  gentle?: boolean;
};

export type WidgetPayload = {
  date: string;
  tz: string;
  kcal_remaining: number | null;
  protein_remaining_g: number | null;
  water_ml: number;
  water_target_ml: number | null;
  streak: number;
  level: number;
  energy: number | null;
  energy_level: WidgetEnergyLevel | null;
  kcal_target: number | null;
  protein_target_g: number | null;
  mood: MascotMood;
  gear: MascotGear[];
  gentle: boolean;
  updated_at: string;
};

const int = (n: number) => Math.round(n);
const target = (n: number | null) => (n != null && n > 0 ? int(n) : null);

/** Arma el payload del widget con valores acotados y redondeados (lo que se manda es texto estable). */
export function widgetPayload(input: WidgetInput, updatedAt?: string): WidgetPayload {
  return {
    date: input.date,
    tz: input.tz,
    kcal_remaining: input.gentle || input.kcalRemaining == null ? null : int(input.kcalRemaining),
    protein_remaining_g: input.proteinRemainingG == null ? null : Math.round(input.proteinRemainingG * 10) / 10,
    water_ml: Math.max(0, int(input.waterMl)),
    water_target_ml: input.waterTargetMl == null ? null : Math.max(0, int(input.waterTargetMl)),
    streak: input.gentle ? 0 : Math.max(0, int(input.streak)),
    level: Math.min(MASCOT_MAX_LEVEL, Math.max(1, int(input.mascotLevel))),
    energy: input.energyScore == null ? null : Math.min(100, Math.max(0, int(input.energyScore))),
    energy_level: input.energyLevel,
    kcal_target: input.gentle ? null : target(input.kcalTarget),
    protein_target_g: target(input.proteinTargetG),
    // La energía se lee justo debajo de Tali: si es baja, Tali descansa.
    mood: input.energyLevel === 'baja' && input.mood !== 'sleepy' ? 'rest' : input.mood,
    gear: [...input.gear],
    gentle: input.gentle === true,
    updated_at: updatedAt ?? new Date().toISOString(),
  };
}

/** Texto que manda al plugin nativo (JSON serializado; el nativo no lo interpreta, solo lo guarda). */
export function widgetJson(payload: WidgetPayload): string {
  return JSON.stringify(payload);
}
