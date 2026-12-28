import type { ConditionId } from './clinical';
import { srpe } from './load';
import type { ConstraintCode, DerivedConstraints, WorkoutHistoryRow } from './readiness';
import { ADULT_AGE } from './safety';

/*
 * Límites que no salen del check-in: lo que la persona marcó en su perfil y lo que ya entrenó hoy.
 * Los umbrales son criterio propio y prudente; no sustituyen la indicación de un profesional.
 * Los códigos y las etiquetas llegan a la IA, así que no nombran la condición: eso solo va en `health_notes`.
 */
export const OLDER_AGE = 65;
export const PROFILE_LABEL = 'Por lo que marcaste en tu perfil, ritmo moderado: que puedas platicar mientras lo haces';

const HEALTH_NOTE: Partial<Record<ConditionId, string>> = {
  embarazo:
    'Embarazo: pregunta a tu profesional de la salud qué ejercicio te conviene. Para y pide ayuda médica si tienes sangrado, mareo, dolor en el pecho o contracciones.',
  hipertension:
    'Hipertensión: suelta el aire al hacer fuerza, sin aguantar la respiración. Si tu presión no está controlada, consulta antes de entrenar.',
  diabetes:
    'Diabetes: revisa tu glucosa antes de entrenar si te la mides, y ten a la mano algo dulce por si baja. Esta rutina no la toma en cuenta.',
  renal: 'Enfermedad renal: confirma con tu profesional de la salud qué esfuerzo y cuánta agua te convienen.',
  tiroides: 'Tiroides: si tu tratamiento cambió o sientes palpitaciones, consulta antes de entrenar fuerte.',
};

type Change = { codes: ConstraintCode[]; label?: string; rpe?: number; volume?: number };
const limit = (c: DerivedConstraints, { codes, label, rpe = 9, volume = 1 }: Change): DerivedConstraints => ({
  ...c,
  codes: [...new Set([...c.codes, ...codes])],
  labels_es: label && !c.labels_es.includes(label) ? [...c.labels_es, label] : c.labels_es,
  rpe_max: Math.min(c.rpe_max, rpe),
  volume_factor: Math.min(c.volume_factor, volume),
});

/** Condiciones de salud y edad. */
export function withProfileCare(
  c: DerivedConstraints,
  { conditions, age }: { conditions: readonly string[]; age: number | null },
): DerivedConstraints {
  let out = c;
  if (conditions.includes('embarazo')) {
    out = limit(out, {
      codes: ['intensidad_moderada', 'sin_acostarse', 'bajo_impacto', 'hold_progress'],
      label: PROFILE_LABEL,
      rpe: 5,
    });
  }
  if (conditions.includes('hipertension')) {
    out = limit(out, { codes: ['intensidad_moderada'], label: PROFILE_LABEL, rpe: 6 });
  }
  if (age != null && age < ADULT_AGE) {
    out = limit(out, { codes: ['progresivo'], label: 'Por tu edad: primero buena técnica, con pesos ligeros', rpe: 7 });
  } else if (age != null && age >= OLDER_AGE) {
    out = limit(out, {
      codes: ['progresivo', 'bajo_impacto'],
      label: 'Por tu edad: sin saltos y subiendo poco a poco',
      rpe: 7,
    });
  }
  const notes = conditions.flatMap((id) => HEALTH_NOTE[id as ConditionId] ?? []);
  return notes.length ? { ...out, health_notes: notes } : out;
}

/** A partir de aquí (minutos × esfuerzo) la sesión de hoy ya pesa en la siguiente: unos 40 min a esfuerzo medio. */
const TODAY_LOAD = 240;
/** Y desde aquí ya no conviene otra: una hora muy dura o más. */
const TODAY_HARD_LOAD = 540;

type TodayRow = Pick<WorkoutHistoryRow, 'local_date' | 'duration_min' | 'rpe' | 'load_srpe'> & {
  kind: string;
  activity?: string | null;
};

/** Lo que ya se entrenó en `date`. No se usa si lo entrenado es justo lo que se había sugerido. */
export function withTodayTraining(c: DerivedConstraints, rows: readonly TodayRow[], date: string): DerivedConstraints {
  const total = (list: readonly TodayRow[], rpe: number) =>
    list.reduce((sum, w) => sum + (w.load_srpe ?? srpe(w.rpe ?? rpe, w.duration_min || 0)), 0);
  const today = rows.filter((w) => w.local_date === date);
  const trained = total(
    today.filter((w) => w.activity !== 'caminata'),
    5,
  );
  // Caminar mucho suaviza lo que sigue, pero no quita el entreno del día.
  const walked = total(
    today.filter((w) => w.activity === 'caminata'),
    3,
  );
  if (trained >= TODAY_HARD_LOAD) {
    return limit(c, {
      codes: ['entreno_fuerte_hoy', 'solo_recuperacion'],
      label: 'Por hoy es suficiente: si acaso, algo muy suave',
      rpe: 4,
      volume: 0.7,
    });
  }
  if (trained + walked >= TODAY_LOAD) {
    return limit(c, {
      codes: ['entreno_hoy'],
      label: 'Es tu segunda sesión del día: va más suave',
      rpe: 6,
      volume: 0.8,
    });
  }
  return c;
}
