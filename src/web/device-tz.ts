import { getUserTz, setUserTz } from './today';

/**
 * Zona horaria de la cuenta. El primer dispositivo la confirma; después, un dispositivo solo la cambia cuando cambia
 * SU propia zona (viaje). Así un portátil en casa y un teléfono de viaje no se pisan a cada apertura.
 */
export type Me = { userId?: string; tz?: string; tz_updated_at?: string | null };

const keyFor = (userId: string) => `brazada_device_tz:${userId}`;
export const deviceTz = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

function reported(userId: string): string | null {
  try {
    return localStorage.getItem(keyFor(userId));
  } catch {
    return null;
  }
}
function remember(userId: string, tz: string): void {
  try {
    localStorage.setItem(keyFor(userId), tz);
  } catch {
    /* sin almacenamiento */
  }
}

/** `claim`: solo si ningún dispositivo la había confirmado. Devuelve la zona vigente en el servidor. */
async function sendTz(tz: string, claim: boolean): Promise<string> {
  const r = await fetch('/api/me/tz', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tz, claim }),
  });
  if (!r.ok) throw new Error(`tz_${r.status}`);
  return ((await r.json()) as { tz: string }).tz;
}

/** Zona que debe usar la app. Si el servidor no responde se usa la de la cuenta y se reintenta en la próxima apertura. */
export async function reconcileTz(me: Me): Promise<string | undefined> {
  const { userId } = me;
  if (!userId) return me.tz;
  const now = deviceTz();
  const last = reported(userId);
  if (last === now) return me.tz;
  try {
    // Dispositivo nuevo en una cuenta ya confirmada: adopta la zona de la cuenta.
    const tz = last == null && me.tz_updated_at ? me.tz : await sendTz(now, last == null);
    remember(userId, now);
    return tz;
  } catch {
    return me.tz;
  }
}

/** La zona del teléfono cambió desde la última vez que este dispositivo la reportó. */
export const deviceTzChanged = (userId: string): boolean => {
  const last = reported(userId);
  return last != null && last !== deviceTz();
};

/** Elección explícita en Perfil: la cuenta pasa a usar la zona de este dispositivo. */
export async function adoptDeviceTz(): Promise<string> {
  const tz = await sendTz(deviceTz(), false);
  setUserTz(tz);
  return getUserTz();
}
