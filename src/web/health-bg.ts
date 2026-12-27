import { Capacitor, registerPlugin } from '@capacitor/core';

export type HcBgStatus = {
  available: boolean;
  /** La versión de Health Connect del teléfono permite leer en segundo plano. */
  featureAvailable: boolean;
  /** La persona concedió el permiso de lectura en segundo plano. */
  granted: boolean;
  /** El trabajo periódico está activado (lo pidió la persona). */
  enabled: boolean;
  /** La sesión caducó: se retoma al abrir la app. */
  needsReauth: boolean;
  lastRunAt: number;
  lastDays: number;
  lastResult: string | null;
  /** Esta versión de la app declara el permiso de SpO₂; las anteriores no traen el campo. */
  oxygenDeclared?: boolean;
};

interface HealthBgPlugin {
  status(): Promise<HcBgStatus>;
  requestBackground(): Promise<{ granted: boolean; reason?: string }>;
  enable(o: { tz: string; origin: string }): Promise<void>;
  disable(): Promise<void>;
  runNow(): Promise<void>;
}

const HealthBg = registerPlugin<HealthBgPlugin>('HealthBg');
const isAndroidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/** Estado del sync en segundo plano; null fuera de la app Android o si el plugin no responde. */
export async function hcBgStatus(): Promise<HcBgStatus | null> {
  if (!isAndroidApp()) return null;
  try {
    return await HealthBg.status();
  } catch {
    return null;
  }
}

/**
 * Activa el sync en segundo plano: pide el permiso de lectura en segundo plano (diálogo de Health Connect)
 * y programa el trabajo cada ~6 h. Solo se llama desde un gesto explícito de la persona.
 */
export async function enableHcBackground(tz: string): Promise<{ ok: boolean; reason?: string }> {
  if (!isAndroidApp()) return { ok: false, reason: 'no_android' };
  try {
    const r = await HealthBg.requestBackground();
    if (!r.granted) return { ok: false, reason: r.reason ?? 'sin_permiso' };
    await HealthBg.enable({ tz, origin: window.location.origin });
    return { ok: true };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/** Al abrir la app: si la persona ya lo activó, vuelve a armar el trabajo (renueva la sesión tras un 401). Sin diálogos. */
export async function rearmHcBackground(tz: string): Promise<void> {
  const s = await hcBgStatus();
  if (!s?.enabled || !s.granted) return;
  try {
    await HealthBg.enable({ tz, origin: window.location.origin });
  } catch {
    /* best-effort */
  }
}

export async function runHcBackgroundNow(): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    await HealthBg.runNow();
    return true;
  } catch {
    return false;
  }
}

/** Apaga el trabajo y borra su estado (también al cerrar sesión o eliminar la cuenta). No-op fuera de Android. */
export async function disableHcBackground(): Promise<void> {
  if (!isAndroidApp()) return;
  try {
    await HealthBg.disable();
  } catch {
    /* best-effort */
  }
}
