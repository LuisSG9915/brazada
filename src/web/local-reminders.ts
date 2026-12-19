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

export type LocalReminderConfig = { on: boolean } & Record<ReminderSlot, string | null>;

const KEY = 'brazada.local_reminders';
const ID_BASE = 9000;
const DAYS_AHEAD = 3;
export const DEFAULT_LOCAL_REMINDERS: LocalReminderConfig = { on: false, desayuno: '11:00', comida: '16:00', cena: '21:30' };

const GENTLE_COPY = { title: 'Tali Fitness', body: '¿Cómo vas hoy? Toca para abrir tu espacio.' };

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
      return { on: raw.on === true, desayuno: pick('desayuno'), comida: pick('comida'), cena: pick('cena') };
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
