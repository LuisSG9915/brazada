import { swimZones, type SwimZones } from './css';

/** Ritmo base en movimiento (segundos por 100 m) a esfuerzo moderado (RPE 4–6). */
export const BASE_PACE_100_S: Record<string, number> = {
  crol: 135,
  libre: 135,
  pull: 140,
  mariposa: 145,
  combinado: 150,
  dorso: 155,
  pecho: 165,
  patada: 185,
};

export type SwimZoneKey = keyof SwimZones;

/** Factor multiplicador de ritmo según RPE (menor = más rápido). */
export function paceFactor(rpe?: number | null): number {
  if (rpe == null) return 1.0;
  if (rpe <= 3) return 1.15;
  if (rpe <= 6) return 1.0;
  if (rpe <= 8) return 0.9;
  return 0.82;
}

/** Selecciona la zona porcentual de CSS correspondiente al RPE indicado. */
export function cssZoneForRpe(rpe?: number | null): SwimZoneKey {
  if (rpe == null) return 'aerobico';
  if (rpe <= 3) return 'tecnica';
  if (rpe <= 6) return 'aerobico';
  if (rpe <= 8) return 'umbral';
  return 'rapido';
}

function pacePer100(stroke?: string | null, rpe?: number | null, cssPace100s?: number | null): number {
  const defaultBase = (stroke ? BASE_PACE_100_S[stroke] : undefined) ?? BASE_PACE_100_S.crol;
  if (cssPace100s != null && Number.isFinite(cssPace100s) && cssPace100s > 0) {
    const zones = swimZones(cssPace100s);
    const zonePace = zones[cssZoneForRpe(rpe)];
    return zonePace * (defaultBase / BASE_PACE_100_S.crol);
  }
  return defaultBase * paceFactor(rpe);
}

/**
 * Calibra la salida (`send_off_s`, en múltiplos de 5 s) usando zonas porcentuales de CSS
 * cuando se dispone de `cssPace100s`. Retorna `null` sin CSS válida.
 */
export function calibrateSendOffS(input: {
  distanceM: number;
  stroke?: string | null;
  zone?: SwimZoneKey;
  rpe?: number | null;
  restS?: number | null;
  cssPace100s?: number | null;
}): number | null {
  const { distanceM, stroke, zone, rpe, restS, cssPace100s } = input;
  if (cssPace100s == null || !Number.isFinite(cssPace100s) || cssPace100s <= 0) return null;
  if (!Number.isFinite(distanceM) || distanceM <= 0) return null;
  const zones = swimZones(cssPace100s);
  const selectedZone = zone ?? cssZoneForRpe(rpe);
  const defaultBase = (stroke ? BASE_PACE_100_S[stroke] : undefined) ?? BASE_PACE_100_S.crol;
  const pace100 = zones[selectedZone] * (defaultBase / BASE_PACE_100_S.crol);
  const swimSec = (distanceM / 100) * pace100;
  const rest = restS != null && Number.isFinite(restS) && restS >= 0 ? restS : 15;
  return Math.max(15, Math.ceil((swimSec + rest) / 5) * 5);
}

/**
 * La salida si se alcanza a nadar la distancia en ese tiempo; si no, null (se descansa por tiempo). Con CSS el límite es
 * algo más rápido que la zona rápida de la persona; sin ella, un ritmo que solo sostiene quien compite.
 */
export function possibleSendOffS(
  sendOffS: number | null | undefined,
  distanceM: number,
  stroke?: string | null,
  cssPace100s?: number | null,
): number | null {
  if (sendOffS == null || !(sendOffS > 0) || !(distanceM > 0)) return null;
  const base = (stroke ? BASE_PACE_100_S[stroke] : undefined) ?? BASE_PACE_100_S.crol;
  const crol = cssPace100s != null && cssPace100s > 0 ? cssPace100s * 0.9 : BASE_PACE_100_S.crol * 0.6;
  return sendOffS >= (distanceM / 100) * crol * (base / BASE_PACE_100_S.crol) ? sendOffS : null;
}

/**
 * Estima la duración total y el tiempo en movimiento (en minutos)
 * a partir de la distancia, el estilo y el esfuerzo percibido.
 */
export function estimateSwimDuration(input: {
  distanceM: number;
  stroke?: string | null;
  rpe?: number | null;
  cssPace100s?: number | null;
}): { durationMin: number; movingMin: number } | null {
  if (!Number.isFinite(input.distanceM) || input.distanceM <= 0) return null;
  const pace100 = pacePer100(input.stroke, input.rpe, input.cssPace100s);
  const movingSec = (input.distanceM / 100) * pace100;
  // Alineado con targets.ts: el tiempo efectivo de nado equivale al 75 % del total.
  const totalSec = movingSec / 0.75;
  return {
    durationMin: Math.max(1, Math.round(totalSec / 60)),
    movingMin: Math.max(1, Math.round(movingSec / 60)),
  };
}

/**
 * Estima la duración total y el tiempo en movimiento (en minutos) para un
 * entreno por series considerando descansos o salidas programadas.
 */
export function estimateSeriesDuration(
  sets: {
    reps: number;
    distanceM: number;
    stroke?: string | null;
    restS?: number | null;
    sendOffS?: number | null;
  }[],
  rpe?: number | null,
  cssPace100s?: number | null,
): { durationMin: number; movingMin: number } | null {
  const valid = sets.filter(
    (s) => Number.isFinite(s.reps) && s.reps > 0 && Number.isFinite(s.distanceM) && s.distanceM > 0,
  );
  if (valid.length === 0) return null;

  let movingSec = 0;
  let totalSec = 0;
  for (const s of valid) {
    const setMoving = ((s.reps * s.distanceM) / 100) * pacePer100(s.stroke, rpe, cssPace100s);
    movingSec += setMoving;
    if (s.sendOffS != null && Number.isFinite(s.sendOffS) && s.sendOffS > 0) {
      totalSec += Math.max(setMoving, s.reps * s.sendOffS);
    } else if (s.restS != null && Number.isFinite(s.restS) && s.restS >= 0) {
      totalSec += setMoving + s.reps * s.restS;
    } else {
      totalSec += setMoving / 0.75;
    }
  }

  return {
    durationMin: Math.max(1, Math.round(totalSec / 60)),
    movingMin: Math.max(1, Math.round(movingSec / 60)),
  };
}
