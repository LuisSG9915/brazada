/** Datos del reloj de un entreno (resumen de Huawei Health u otra app) y cómo mostrarlos. */

/** Métricas que solo aporta el reloj: una edición manual no debe borrarlas al mandar null. */
export const DEVICE_METRICS = [
  'avg_hr',
  'max_hr',
  'kcal_device',
  'swolf',
  'steps',
  'avg_cadence_spm',
  'aerobic_te',
  'anaerobic_te',
  'vo2max',
  'recovery_h',
  'hr_zones',
] as const;

export const DEVICE_COLS = [
  'activity',
  'avg_hr',
  'max_hr',
  'kcal_device',
  'steps',
  'avg_cadence_spm',
  'ascent_m',
  'descent_m',
  'aerobic_te',
  'anaerobic_te',
  'vo2max',
  'recovery_h',
  'hr_zones',
  'swolf',
  'moving_min',
] as const;

export type DeviceMetrics = {
  activity?: string | null;
  avg_hr?: number | null;
  max_hr?: number | null;
  kcal_device?: number | null;
  steps?: number | null;
  avg_cadence_spm?: number | null;
  ascent_m?: number | null;
  descent_m?: number | null;
  aerobic_te?: number | null;
  anaerobic_te?: number | null;
  vo2max?: number | null;
  recovery_h?: number | null;
  /** JSON "[z1..z5]" en minutos (como se guarda) o ya como arreglo. */
  hr_zones?: string | number[] | null;
  swolf?: number | null;
  moving_min?: number | null;
};

export const ACTIVITY_LABEL: Record<string, string> = {
  natacion: 'Natación',
  fuerza: 'Ejercicios',
  casa: 'En casa',
  caminata: 'Caminata',
  carrera: 'Carrera',
  bici: 'Bici',
  futbol: 'Fútbol',
  cardio: 'Cardio',
  otro: 'Entreno',
};

export const ZONE_LABELS = [
  'Aeróbica básica',
  'Aeróbica avanzada',
  'Umbral láctico',
  'Anaeróbica básica',
  'Anaeróbica avanzada',
];

export function parseZones(z: DeviceMetrics['hr_zones']): number[] | null {
  if (z == null) return null;
  let arr: unknown = z;
  if (typeof z === 'string') {
    try {
      arr = JSON.parse(z);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(arr) || arr.length !== 5 || !arr.every((x) => typeof x === 'number' && Number.isFinite(x)))
    return null;
  return arr as number[];
}

/** Ritmo en min/km como "16'46\"". */
export function paceLabel(durationMin: number | null | undefined, distanceM: number | null | undefined): string | null {
  if (!durationMin || !distanceM || distanceM < 100) return null;
  const secPerKm = Math.round((durationMin * 60) / (distanceM / 1000));
  if (!Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 60 * 60) return null;
  return `${Math.floor(secPerKm / 60)}'${String(secPerKm % 60).padStart(2, '0')}"`;
}

const fmt = (v: number, digits = 1) => (Number.isInteger(v) ? String(v) : v.toFixed(digits));

/** Lista [etiqueta, valor] de los datos del reloj presentes, en orden de lectura. */
export function deviceMetricItems(
  w: DeviceMetrics & { duration_min?: number | null; distance_m?: number | null; kind?: string },
): [string, string][] {
  const out: [string, string][] = [];
  if (w.avg_hr != null || w.max_hr != null) {
    out.push(['FC media / máx', `${w.avg_hr ?? '–'} / ${w.max_hr ?? '–'} lpm`]);
  }
  const pace = w.kind !== 'swim' && w.kind !== 'gym' ? paceLabel(w.duration_min, w.distance_m) : null;
  if (pace) out.push(['Ritmo medio', `${pace} /km`]);
  if (w.moving_min != null && w.kind === 'swim') out.push(['Tiempo nadando', `${fmt(w.moving_min)} min`]);
  if (w.swolf != null) out.push(['SWOLF', fmt(w.swolf)]);
  if (w.steps != null) out.push(['Pasos', w.steps.toLocaleString('es-MX')]);
  if (w.avg_cadence_spm != null) out.push(['Cadencia', `${w.avg_cadence_spm} pasos/min`]);
  if (w.ascent_m != null || w.descent_m != null) {
    out.push([
      'Ascenso / descenso',
      `${w.ascent_m != null ? fmt(w.ascent_m) : '–'} / ${w.descent_m != null ? fmt(w.descent_m) : '–'} m`,
    ]);
  }
  if (w.kcal_device != null) out.push(['Kcal del reloj', String(Math.round(w.kcal_device))]);
  if (w.aerobic_te != null) out.push(['Efecto aeróbico', `${fmt(w.aerobic_te)} · ${teLabel(w.aerobic_te)}`]);
  if (w.anaerobic_te != null) out.push(['Efecto anaeróbico', `${fmt(w.anaerobic_te)} · ${teLabel(w.anaerobic_te)}`]);
  if (w.vo2max != null) out.push(['VO2 máx', fmt(w.vo2max)]);
  if (w.recovery_h != null) out.push(['Recuperación', `${fmt(w.recovery_h)} h`]);
  return out;
}

/** Escala de efecto de entrenamiento (Firstbeat/Huawei). */
export function teLabel(te: number): string {
  if (te < 1) return 'sin efecto';
  if (te < 2) return 'recuperación';
  if (te < 3) return 'mantenimiento';
  if (te < 4) return 'mejora';
  if (te < 5) return 'gran mejora';
  return 'exceso';
}

/** RPE sugerido a partir del efecto de entrenamiento del reloj (el usuario lo puede cambiar). */
export function rpeFromTe(aerobic: number | null | undefined, anaerobic: number | null | undefined): number | null {
  const te = Math.max(aerobic ?? -1, anaerobic ?? -1);
  if (te < 0) return null;
  if (te < 2) return 3;
  if (te < 3) return 4;
  if (te < 4) return 6;
  if (te < 5) return 8;
  return 9;
}
