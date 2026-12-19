import { isGentleMode } from './gentle-mode';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { localDb } from './db/local';
import { todayLocal } from './today';

/**
 * Recordatorios de comidas en la app nativa de Android: notificaciones locales (el WebView no tiene Web Push).
 * Se programan los próximos días; al abrir o cerrar la app se reprograman y se omiten las comidas ya registradas hoy.
 */
export const REMINDER_SLOTS = ['desayuno', 'comida', 'cena'] as const;
export type ReminderSlot = (typeof REMINDER_SLOTS)[number];

/** Avisos que no son comidas: el check-in de la mañana y cerrar el día. Quien ya tenía la config guardada los recibe apagados. */
export const EXTRA_REMINDERS = ['checkin', 'cierre'] as const;
export type ExtraReminder = (typeof EXTRA_REMINDERS)[number];

export type LocalReminderConfig = { on: boolean } & Record<ReminderSlot | ExtraReminder, string | null>;

const KEY = 'brazada.local_reminders';
const ID_BASE = 9000;
const DAYS_AHEAD = 3;
export const DEFAULT_LOCAL_REMINDERS: LocalReminderConfig = { on: false, desayuno: '11:00', comida: '16:00', cena: '21:30', checkin: null, cierre: null };

const GENTLE_COPY = { title: 'Tali Fitness', body: '¿Cómo vas hoy? Toca para abrir tu espacio.' };

const EXTRA_COPY: Record<ExtraReminder, { title: string; body: string; url: string }> = {
  checkin: { title: 'Tali Fitness', body: '¿Cómo amaneciste? Un check-in de 20 segundos ajusta tu día.', url: '/checkin' },
  cierre: { title: 'Tali Fitness', body: '¿Cerramos el día? Mira si te falta algo por registrar.', url: '/cerrar-dia' },
};

const COPY: Record<ReminderSlot, { title: string; body: string }> = {
  desayuno: { title: 'Tali Fitness', body: '¿Ya apuntaste tu desayuno? Toca para registrarlo en segundos.' },
  comida: { title: 'Tali Fitness', body: '¿Ya apuntaste tu comida? Toca para registrarla en segundos.' },
  cena: { title: 'Tali Fitness', body: '¿Ya apuntaste tu cena? Toca para registrarla en segundos.' },
};

export const isNativeReminders = (): boolean => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function getLocalReminders(): LocalReminderConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') {
      const pick = (s: ReminderSlot) => (typeof raw[s] === 'string' && HHMM.test(raw[s]) ? raw[s] : null);
      const pickX = (k: ExtraReminder) => (typeof raw[k] === 'string' && HHMM.test(raw[k]) ? raw[k] : null);
      return { on: raw.on === true, desayuno: pick('desayuno'), comida: pick('comida'), cena: pick('cena'), checkin: pickX('checkin'), cierre: pickX('cierre') };
    }
  } catch { /* almacenamiento o JSON inválido */ }
  return { ...DEFAULT_LOCAL_REMINDERS };
}

export async function saveLocalReminders(cfg: LocalReminderConfig): Promise<void> {
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* sin almacenamiento */ }
  await refreshLocalReminders();
}

/** Pide el permiso de notificaciones (Android 13+). Devuelve true si quedó concedido. */
export async function requestReminderPermission(): Promise<boolean> {
  if (!isNativeReminders()) return false;
  const cur = await LocalNotifications.checkPermissions();
  if (cur.display === 'granted') return true;
  return (await LocalNotifications.requestPermissions()).display === 'granted';
}

async function cancelOurs(): Promise<void> {
  const { notifications } = await LocalNotifications.getPending();
  const ours = notifications.filter((n) => n.id >= ID_BASE && n.id < ID_BASE + 100);
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
}

export async function cancelLocalReminders(): Promise<void> {
  if (!isNativeReminders()) return;
  await cancelOurs().catch(() => undefined);
  // Al cerrar sesión o borrar datos también se apagan los avisos de tomas.
  try { localStorage.removeItem('brazada.med_reminders'); } catch { /* sin almacenamiento */ }
  await refreshMedReminders();
}

/** El check-in de hoy ya se hizo (sueño y energía guardados): no se avisa. */
async function checkinDoneToday(): Promise<boolean> {
  try {
    const w = await localDb.table('wellness').get(todayLocal());
    return !!w && !w.deleted_at && w.sleep_quality != null && w.fatigue != null;
  } catch {
    return false;
  }
}

async function loggedSlotsToday(): Promise<Set<string>> {
  try {
    const meals = await localDb.table('meal').where('local_date').equals(todayLocal()).toArray();
    return new Set(meals.filter((m) => !m.deleted_at).map((m) => String(m.slot)));
  } catch {
    return new Set();
  }
}

/** Reprograma las notificaciones según la configuración guardada. Seguro de llamar muchas veces. */
export async function refreshLocalReminders(): Promise<void> {
  if (!isNativeReminders()) return;
  try {
    await cancelOurs();
    const cfg = getLocalReminders();
    if (!cfg.on) return;
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
    // Modo suave: sin invitación a registrar comida; un aviso neutro.
    const gentle = isGentleMode();
    const logged = await loggedSlotsToday();
    const now = Date.now();
    const notifications: Parameters<typeof LocalNotifications.schedule>[0]['notifications'] = [];
    for (let day = 0; day < DAYS_AHEAD; day++) {
      REMINDER_SLOTS.forEach((slot, i) => {
        const hhmm = cfg[slot];
        if (!hhmm || (day === 0 && logged.has(slot))) return;
        const [h, m] = hhmm.split(':').map(Number);
        const at = new Date();
        at.setDate(at.getDate() + day);
        at.setHours(h, m, 0, 0);
        if (at.getTime() <= now) return;
        notifications.push({
          id: ID_BASE + day * 10 + i + 1, ...(gentle ? GENTLE_COPY : COPY[slot]), schedule: { at, allowWhileIdle: true },
          extra: { url: gentle ? '/' : `/comida/nueva?slot=${slot}` },
        });
      });
    }
    const checkinDone = await checkinDoneToday();
    EXTRA_REMINDERS.forEach((k, j) => {
      const hhmm = cfg[k];
      if (!hhmm) return;
      for (let day = 0; day < DAYS_AHEAD; day++) {
        if (day === 0 && k === 'checkin' && checkinDone) continue;
        const [h, m] = hhmm.split(':').map(Number);
        const at = new Date();
        at.setDate(at.getDate() + day);
        at.setHours(h, m, 0, 0);
        if (at.getTime() <= now) continue;
        const c = EXTRA_COPY[k];
        // Modo suave: el cierre del día (kcal, proteína) se cambia por el aviso neutro.
        const copy = gentle && k === 'cierre' ? { ...GENTLE_COPY, url: '/' } : c;
        notifications.push({
          id: ID_BASE + day * 10 + REMINDER_SLOTS.length + j + 1, title: copy.title, body: copy.body,
          schedule: { at, allowWhileIdle: true }, extra: { url: copy.url },
        });
      }
    });
    if (notifications.length) await LocalNotifications.schedule({ notifications });
  } catch { /* el plugin no está disponible: sin recordatorios locales */ }
}

/** Al tocar una notificación abre el registro de la comida. Devuelve la función de limpieza. */
export function installReminderTapHandler(go: (url: string) => void): () => void {
  if (!isNativeReminders()) return () => undefined;
  let handle: { remove: () => Promise<void> } | null = null;
  let disposed = false;
  void LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const url = e.notification.extra?.url;
    if (typeof url === 'string' && url.startsWith('/')) go(url);
  }).then((h) => { if (disposed) void h.remove(); else handle = h; }).catch(() => undefined);

  const onVis = () => { void refreshLocalReminders(); };
  document.addEventListener('visibilitychange', onVis);
  void refreshLocalReminders();
  return () => { disposed = true; document.removeEventListener('visibilitychange', onVis); void handle?.remove(); };
}

/** Aviso de prueba a los 3 segundos. */
export async function testLocalReminder(): Promise<boolean> {
  if (!(await requestReminderPermission())) return false;
  await LocalNotifications.schedule({
    notifications: [{
      id: ID_BASE + 99, title: 'Tali Fitness', body: 'Así se verán tus recordatorios de comidas.',
      schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true }, extra: { url: '/' },
    }],
  });
  return true;
}

// ---- Recordatorio de tomas (medicamentos y suplementos) ----

const MED_KEY = 'brazada.med_reminders';
const MED_ID_BASE = 9100;
const MED_ID_MAX = 9400;

export const getMedRemindersOn = (): boolean => {
  try { return JSON.parse(localStorage.getItem(MED_KEY) ?? '{}').on === true; } catch { return false; }
};

export async function setMedRemindersOn(on: boolean): Promise<boolean> {
  if (on && !(await requestReminderPermission())) return false;
  try { localStorage.setItem(MED_KEY, JSON.stringify({ on })); } catch { /* sin almacenamiento */ }
  await refreshMedReminders();
  return true;
}

/**
 * Reprograma los avisos de tomas: uno por medicamento con hora, los próximos días. Apagado por defecto.
 * El texto no lleva el nombre (se ve en la pantalla bloqueada) y es igual en modo suave.
 */
export async function refreshMedReminders(): Promise<void> {
  if (!isNativeReminders()) return;
  try {
    const { notifications: pending } = await LocalNotifications.getPending();
    const ours = pending.filter((n) => n.id >= MED_ID_BASE && n.id < MED_ID_MAX);
    if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
    if (!getMedRemindersOn()) return;
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
    const { activeMeds, takenIds } = await import('./meds');
    const meds = (await activeMeds()).filter((m) => m.time_hhmm && HHMM.test(m.time_hhmm)).slice(0, 30);
    const takenToday = await takenIds(todayLocal());
    const now = Date.now();
    const notifications: Parameters<typeof LocalNotifications.schedule>[0]['notifications'] = [];
    meds.forEach((m, i) => {
      for (let day = 0; day < DAYS_AHEAD; day++) {
        if (day === 0 && takenToday.has(m.id)) continue;
        const [h, min] = m.time_hhmm!.split(':').map(Number);
        const at = new Date();
        at.setDate(at.getDate() + day);
        at.setHours(h, min, 0, 0);
        if (at.getTime() <= now) continue;
        notifications.push({
          id: MED_ID_BASE + i * 10 + day, title: 'Tali Fitness', body: `Tienes una toma programada a las ${m.time_hhmm}.`,
          schedule: { at, allowWhileIdle: true }, extra: { url: '/medicamentos' },
        });
      }
    });
    if (notifications.length) await LocalNotifications.schedule({ notifications });
  } catch { /* el plugin no está disponible */ }
}
