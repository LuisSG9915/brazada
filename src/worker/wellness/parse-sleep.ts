import { z } from 'zod';
import type { Env } from '../env';
import type { AiProvider } from '../ai/provider';
import { runAi, type AiBlocked } from '../ai/run';
import { isHHMM, sleepHours } from '../../shared/sleep';

export const parseSleepInput = z.object({
  image: z
    .string()
    .regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/)
    .max(2_500_000),
});
export type ParseSleepInput = z.infer<typeof parseSleepInput>;

export const sleepModelOutput = z.object({
  sleep_h: z.number().nullable(),
  bed_time: z.string().nullable(),
  wake_time: z.string().nullable(),
  deep_min: z.number().nullable(),
  rem_min: z.number().nullable(),
  light_min: z.number().nullable(),
  awake_min: z.number().nullable(),
  score: z.number().nullable(),
  resting_hr: z.number().nullable(),
  hrv_ms: z.number().nullable(),
  note: z.string().nullable(),
});

export const sleepModelJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'sleep_h',
    'bed_time',
    'wake_time',
    'deep_min',
    'rem_min',
    'light_min',
    'awake_min',
    'score',
    'resting_hr',
    'hrv_ms',
    'note',
  ],
  properties: {
    sleep_h: { type: ['number', 'null'] },
    bed_time: { type: ['string', 'null'] },
    wake_time: { type: ['string', 'null'] },
    deep_min: { type: ['number', 'null'] },
    rem_min: { type: ['number', 'null'] },
    light_min: { type: ['number', 'null'] },
    awake_min: { type: ['number', 'null'] },
    score: { type: ['number', 'null'] },
    resting_hr: { type: ['number', 'null'] },
    hrv_ms: { type: ['number', 'null'] },
    note: { type: ['string', 'null'] },
  },
};

export type ParseSleepResult = {
  sleep_h: number | null;
  bed_time: string | null;
  wake_time: string | null;
  deep_min: number | null;
  rem_min: number | null;
  light_min: number | null;
  awake_min: number | null;
  score: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
  note: string | null;
  ai_run_id?: string;
  error?: 'no_entendido';
};

const EMPTY_SLEEP: Omit<ParseSleepResult, 'ai_run_id' | 'error'> = {
  sleep_h: null,
  bed_time: null,
  wake_time: null,
  deep_min: null,
  rem_min: null,
  light_min: null,
  awake_min: null,
  score: null,
  resting_hr: null,
  hrv_ms: null,
  note: null,
};

const SYSTEM = `Eres un asistente que lee capturas de pantalla de análisis de sueño de Health Connect (Android), Huawei Health u otras apps de salud en español o inglés.
Responde SOLO con JSON válido con esta forma, sin texto adicional ni markdown:
{"sleep_h":number|null,"bed_time":string|null,"wake_time":string|null,"deep_min":number|null,"rem_min":number|null,"light_min":number|null,"awake_min":number|null,"score":number|null,"resting_hr":number|null,"hrv_ms":number|null,"note":string|null}
Reglas:
- "sleep_h": duración total dormida en horas decimales (por ejemplo, "7 h 15 min" -> 7.25). Si aparecen tiempo en cama y tiempo dormido, prefiere el tiempo dormido.
- "bed_time" y "wake_time": hora de dormir y hora de despertar en formato 24 horas "HH:MM" (convierte AM/PM o a.m./p.m. a 24 h).
- Fases en minutos enteros: "deep_min" (Sueño profundo / Deep), "rem_min" (MOR / REM), "light_min" (Sueño ligero / Light), "awake_min" (Despierto / Awake). Convierte "1 h 20 min" a 80.
- "score": puntuación de sueño (0–100) si aparece.
- "resting_hr": frecuencia cardíaca en reposo (lpm/bpm) si aparece; "hrv_ms": variabilidad cardíaca (ms) si aparece.
- Usa null en cualquier dato que no sea visible en la captura; nunca inventes valores.
- Si la imagen no muestra un análisis de sueño o es ilegible, devuelve null en todos los campos numéricos/horarios y explica brevemente por qué en "note".`;

/** Normaliza horas en formato 24h ("23:30", "6:45") o 12h ("11:30 p.m.", "6:45 AM") a "HH:MM". */
export function normalizeTime(v: string | null | undefined): string | null {
  if (!v) return null;
  const clean = v.trim().toLowerCase().replace(/\s+/g, ' ');
  const m = /^(\d{1,2}):(\d{2})(?:\s*([ap])\.?\s*m\.?)?$/.exec(clean);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const meridiem = m[3];
  if (mm < 0 || mm > 59) return null;
  if (meridiem) {
    if (hh < 1 || hh > 12) return null;
    if (meridiem === 'a' && hh === 12) hh = 0;
    else if (meridiem === 'p' && hh !== 12) hh += 12;
  } else if (hh < 0 || hh > 23) {
    return null;
  }
  const out = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return isHHMM(out) ? out : null;
}

const intIn = (v: number | null, min: number, max: number): number | null =>
  v != null && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : null;

const numIn = (v: number | null, min: number, max: number, factor: number, exclusiveMin = false): number | null => {
  if (v == null || !Number.isFinite(v) || v > max) return null;
  if (exclusiveMin ? v <= min : v < min) return null;
  return Math.round(v * factor) / factor;
};

export async function parseSleepScreenshot(
  deps: { env: Env; userId: string; provider?: AiProvider },
  input: ParseSleepInput,
): Promise<ParseSleepResult | { error: AiBlocked }> {
  const res = await runAi(
    { env: deps.env, userId: deps.userId, kind: 'read_screenshot', provider: deps.provider },
    {
      system: SYSTEM,
      user: 'Extrae los datos del análisis de sueño visibles en esta captura de pantalla.',
      jsonSchema: { name: 'read_sleep_screenshot', schema: sleepModelJsonSchema },
      images: [input.image],
    },
    sleepModelOutput,
  );

  if (!res.ok) {
    if (res.error !== 'no_entendido') return { error: res.error };
    return { ...EMPTY_SLEEP, error: 'no_entendido' };
  }

  const raw = res.data;
  const bed_time = normalizeTime(raw.bed_time);
  const wake_time = normalizeTime(raw.wake_time);
  let sleep_h = numIn(raw.sleep_h, 0, 24, 100, true);
  if (sleep_h == null && bed_time && wake_time) {
    sleep_h = sleepHours(bed_time, wake_time);
  }

  const normalized: ParseSleepResult = {
    sleep_h,
    bed_time,
    wake_time,
    deep_min: intIn(raw.deep_min, 0, 1440),
    rem_min: intIn(raw.rem_min, 0, 1440),
    light_min: intIn(raw.light_min, 0, 1440),
    awake_min: intIn(raw.awake_min, 0, 1440),
    score: intIn(raw.score, 0, 100),
    resting_hr: intIn(raw.resting_hr, 25, 140),
    hrv_ms: numIn(raw.hrv_ms, 1, 300, 10),
    note: raw.note?.trim() ? raw.note.trim() : null,
    ai_run_id: res.runId,
  };

  if (
    normalized.sleep_h == null &&
    normalized.bed_time == null &&
    normalized.wake_time == null &&
    normalized.resting_hr == null &&
    normalized.hrv_ms == null
  ) {
    return { ...normalized, error: 'no_entendido' };
  }

  return normalized;
}
