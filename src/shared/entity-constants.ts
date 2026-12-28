// Constantes de entidades sin Zod: el cliente las importa sin arrastrar los esquemas al bundle principal.
import type { EntityName } from './entities';
import { DEVICE_METRICS } from './workout-metrics';

/** Tope de `ai_name`; la pantalla recorta antes de guardar para que un nombre largo no rechace la fila. */
export const AI_NAME_MAX = 200;

/**
 * Columnas que un cliente antiguo (o una pantalla que no las conoce) no debe borrar al mandar null.
 * El servidor las conserva con COALESCE (sync/apply.ts) y el cliente fusiona la fila existente en
 * `save()` (web/db/local.ts) para que guardar ánimo o check-in no borre datos del reloj del teléfono.
 */
export const KEEP_IF_NULL: Partial<Record<EntityName, string[]>> = {
  profile: [
    'mascot_name',
    'detail_mode',
    'movement_profile',
    'allergies',
    'conditions',
    'medications',
    // Seguridad y permiso: un teléfono con el perfil anterior al cuestionario manda null y no debe borrarlos.
    // Retirar el permiso tiene su propia ruta (account/consent/withdraw).
    'ed_screen_positive',
    'ed_screen_at',
    'health_disclaimer_at',
    'health_consent_at',
    'health_consent_version',
  ],
  recipe: ['is_combo'],
  // Al editar una comida, una pantalla que no conoce estos datos manda null y no debe borrarlos.
  meal_item: ['cal_factor', 'grams_source', 'ai_name', 'ai_food_id'],
  wellness: [
    // Métricas del reloj (fusión o ingesta): una pantalla que no las conoce manda null y no debe borrarlas.
    'sleep_h',
    'bed_time',
    'wake_time',
    'resting_hr',
    'hrv_ms',
    'spo2_pct',
    'deep_min',
    'rem_min',
    'light_min',
    'awake_min',
    'awakenings',
    'sleep_stages',
    // Ánimo y nota: los fija la persona en una pantalla; otra que no los conoce no debe borrarlos.
    'mood',
    'mood_note',
  ],
  // El nombre de la rutina lo pone la app nueva: un teléfono atrasado no debe borrarlo.
  workout: [...DEVICE_METRICS, 'title', 'watch_id'],
  // Una app anterior no conoce los bloques cronometrados y no debe convertirlos en series de pesas.
  gym_set: ['block', 'duration_s', 'rounds'],
  // Mover la fecha en un teléfono atrasado no reabre una meta ya cumplida.
  goal: ['completed_at'],
  // Archivar desde un teléfono atrasado no convierte un programa en un plan normal.
  plan: ['program', 'program_days'],
};

/** Id de la marca «día completo»; con prefijo para no confundirse con `wellness`, cuyo id es la fecha. */
export const dayStatusId = (localDate: string) => `dia_${localDate}`;
